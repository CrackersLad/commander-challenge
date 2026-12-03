import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

const TIER_FILES = {
  '1': 'tests/security/e2e/tier1_boundaries.test.mjs',
  '2': 'tests/security/e2e/tier2_corners.test.mjs',
  '3': 'tests/security/e2e/tier3_cross_feature.test.mjs',
  '4': 'tests/security/e2e/tier4_scenarios.test.mjs'
};

function parseArgs(argv) {
  let mode = null;
  let tiers = ['1', '2', '3', '4'];

  for (const arg of argv) {
    if (arg === '--isolated') mode = 'isolated';
    else if (arg === '--attached') mode = 'attached';
    else if (arg.startsWith('--tier=')) {
      const raw = arg.slice('--tier='.length).trim();
      const parsed = raw.split(',').map((t) => t.trim()).filter(Boolean);
      for (const t of parsed) {
        if (!TIER_FILES[t]) {
          throw new Error(`Invalid --tier value "${t}". Valid values: 1, 2, 3, 4`);
        }
      }
      tiers = parsed;
    } else if (arg === '--help' || arg === '-h') {
      console.log(`Usage: node tests/security/e2e/run_e2e_security.mjs [--isolated|--attached] [--tier=1|2|3|4]`);
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (!mode) {
    mode = process.env.FIREBASE_DATABASE_EMULATOR_HOST ? 'attached' : 'isolated';
  }

  return { mode, tiers };
}

function runProcess(command, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(command, args, {
      cwd: opts.cwd || REPO_ROOT,
      env: opts.env || process.env,
      stdio: 'inherit',
      shell: Boolean(opts.shell)
    });
    proc.on('error', reject);
    proc.on('exit', (code, signal) => {
      resolve({ code: code ?? (signal ? 1 : 0), signal });
    });
  });
}

function getJavaMajorVersion(javaBin) {
  const res = spawnSync(javaBin, ['-version'], { encoding: 'utf8' });
  if (res.error) return 0;
  return parseJavaMajor(`${res.stdout || ''}\n${res.stderr || ''}`);
}

function parseJavaMajor(text) {
  const m = String(text).match(/version "(\d+)(?:\.(\d+))?/);
  if (!m) return 0;
  const first = parseInt(m[1], 10);
  if (first === 1 && m[2]) return parseInt(m[2], 10);
  return first;
}

function resolveJava21Env(baseEnv) {
  if (getJavaMajorVersion('java') >= 21) {
    return {};
  }
  const candidates = [
    baseEnv.JAVA_HOME,
    'C:\\Program Files\\Android\\Android Studio\\jbr',
    ...['C:\\Program Files\\Java', 'C:\\Program Files\\Eclipse Adoptium', 'C:\\Program Files\\Microsoft', 'C:\\Program Files\\Zulu']
      .flatMap((dir) => {
        try {
          return fs.readdirSync(dir).map((sub) => path.join(dir, sub));
        } catch {
          return [];
        }
      })
  ].filter(Boolean);

  for (const home of candidates) {
    const bin = path.join(home, 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
    if (fs.existsSync(bin) && getJavaMajorVersion(bin) >= 21) {
      const sep = process.platform === 'win32' ? ';' : ':';
      return {
        JAVA_HOME: home,
        PATH: `${path.join(home, 'bin')}${sep}${baseEnv.PATH || ''}`
      };
    }
  }
  return {};
}

async function runAttached(testFiles) {
  console.log(`[E2E Runner] Running in --attached mode against active emulators...`);
  const { code } = await runProcess(process.execPath, ['--test', ...testFiles], {
    cwd: REPO_ROOT,
    env: process.env,
    shell: false
  });
  return code;
}

async function runIsolated(testFiles) {
  const repoFbPath = path.join(REPO_ROOT, 'firebase.json');
  const repoFb = JSON.parse(fs.readFileSync(repoFbPath, 'utf8'));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'edh-e2e-'));
  const tmpFbPath = path.join(tmpDir, 'firebase.json');

  const isoPorts = {
    auth: 9299,
    database: 9200,
    functions: 5201,
    hosting: 5200
  };

  const functionsCfg = Array.isArray(repoFb.functions)
    ? repoFb.functions.map((fn) => ({
        ...fn,
        source: path.resolve(REPO_ROOT, fn.source || 'functions')
      }))
    : [{
        source: path.join(REPO_ROOT, 'functions'),
        codebase: 'default',
        disallowLegacyRuntimeConfig: true
      }];

  const isoConfig = {
    hosting: {
      ...(repoFb.hosting || {}),
      public: path.resolve(REPO_ROOT, repoFb.hosting?.public || 'public')
    },
    database: {
      rules: path.resolve(REPO_ROOT, repoFb.database?.rules || 'database.rules.json')
    },
    functions: functionsCfg,
    emulators: {
      auth: { port: isoPorts.auth },
      database: { port: isoPorts.database },
      functions: { port: isoPorts.functions },
      hosting: { port: isoPorts.hosting },
      ui: { enabled: false },
      singleProjectMode: true
    }
  };

  fs.writeFileSync(tmpFbPath, JSON.stringify(isoConfig, null, 2), 'utf8');
  console.log(`[E2E Runner] Isolated config written to ${tmpFbPath}`);
  console.log(`[E2E Runner] Ports: auth=${isoPorts.auth}, database=${isoPorts.database}, functions=${isoPorts.functions}, hosting=${isoPorts.hosting}`);

  const testCmd = `node --test ${testFiles.join(' ')}`;
  const isWin = process.platform === 'win32';
  const firebaseBin = isWin ? 'firebase.cmd' : 'firebase';
  const execArgs = [
    'emulators:exec',
    '--config',
    isWin ? `"${tmpFbPath}"` : tmpFbPath,
    '--project',
    'commander-challenge',
    '--only',
    'auth,database,functions,hosting',
    isWin ? `"${testCmd}"` : testCmd
  ];

  const java21Env = resolveJava21Env(process.env);
  if (java21Env.JAVA_HOME) {
    console.log(`[E2E Runner] Using Java 21+ from ${java21Env.JAVA_HOME}`);
  }

  try {
    const { code } = await runProcess(
      firebaseBin,
      execArgs,
      {
        cwd: REPO_ROOT,
        shell: isWin,
        env: {
          ...process.env,
          ...java21Env,
          FIREBASE_DATABASE_EMULATOR_HOST: `127.0.0.1:${isoPorts.database}`,
          FIREBASE_AUTH_EMULATOR_HOST: `127.0.0.1:${isoPorts.auth}`,
          FUNCTIONS_EMULATOR_HOST: `127.0.0.1:${isoPorts.functions}`,
          E2E_HOSTING_PORT: String(isoPorts.hosting)
        }
      }
    );
    return code;
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore temp cleanup errors
    }
  }
}

async function main() {
  const { mode, tiers } = parseArgs(process.argv.slice(2));
  const testFiles = tiers
    .map((t) => TIER_FILES[t])
    .filter((rel) => fs.existsSync(path.join(REPO_ROOT, rel)));

  if (testFiles.length === 0) {
    console.error(`[E2E Runner] No test files found for tiers: ${tiers.join(',')}`);
    process.exit(1);
  }

  const exitCode = mode === 'isolated'
    ? await runIsolated(testFiles)
    : await runAttached(testFiles);

  process.exit(exitCode);
}

main().catch((err) => {
  console.error('[E2E Runner] Fatal error:', err);
  process.exit(1);
});
