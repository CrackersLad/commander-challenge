const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 8089;
const ROOT_DIR = path.resolve(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.wasm': 'application/wasm',
  '.jar': 'application/java-archive',
  '.class': 'application/java-vm',
  '.txt': 'text/plain; charset=utf-8',
  '.properties': 'text/plain; charset=utf-8'
};

const ALLOWED_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function applySecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Accept-Ranges', 'bytes');
}

function applyForgeCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type, Accept');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
}

const server = http.createServer((req, res) => {
  applySecurityHeaders(res);

  if (!ALLOWED_METHODS.has(req.method)) {
    res.writeHead(405, {
      'Allow': 'GET, HEAD, OPTIONS',
      'Content-Type': 'text/plain; charset=utf-8'
    });
    res.end('405 Method Not Allowed');
    return;
  }

  let rawPathname;
  try {
    rawPathname = decodeURIComponent((req.url || '/').split('?')[0]);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('400 Bad Request');
    return;
  }

  if (rawPathname.includes('\0')) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('400 Bad Request');
    return;
  }

  // Normalize slashes and handle root / CheerpJ /app/ mount prefix
  let reqPath = rawPathname.replace(/\\+/g, '/').replace(/\/+/g, '/');
  if (reqPath.startsWith('/app/')) {
    reqPath = reqPath.substring(4);
  }
  if (reqPath === '/' || reqPath === '') {
    reqPath = '/index.html';
  }

  if (reqPath.startsWith('/forge-engine/')) {
    applyForgeCorsHeaders(res);
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const rangeHeader = req.headers.range;
  console.log(`[HTTP ${req.method}] ${reqPath} ${rangeHeader ? '(Range: ' + rangeHeader + ')' : ''}`);

  // Containment check using path.resolve + path.relative
  const relativeCandidate = reqPath.replace(/^\/+/, '');
  const filePath = path.resolve(ROOT_DIR, relativeCandidate);
  const rel = path.relative(ROOT_DIR, filePath);

  if (!rel || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('403 Forbidden');
    return;
  }

  // Block dotfiles and dot-directories (consistent with firebase.json "**/.*")
  if (rel.split(path.sep).some(seg => seg.startsWith('.'))) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found');
    return;
  }

  fs.stat(filePath, (err, stats) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
      return;
    }

    if (stats.isDirectory()) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('403 Forbidden');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'text/plain; charset=utf-8';
    const totalSize = stats.size;

    // Support HTTP Range Requests with strict validation
    if (rangeHeader) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader).trim());
      if (!match || (match[1] === '' && match[2] === '') || totalSize === 0) {
        res.writeHead(416, {
          'Content-Range': `bytes */${totalSize}`,
          'Content-Type': 'text/plain; charset=utf-8'
        });
        res.end('416 Requested Range Not Satisfiable');
        return;
      }

      let start;
      let end;
      if (match[1] === '') {
        const suffixLen = Number(match[2]);
        if (!Number.isSafeInteger(suffixLen) || suffixLen <= 0) {
          res.writeHead(416, {
            'Content-Range': `bytes */${totalSize}`,
            'Content-Type': 'text/plain; charset=utf-8'
          });
          res.end('416 Requested Range Not Satisfiable');
          return;
        }
        start = Math.max(0, totalSize - suffixLen);
        end = totalSize - 1;
      } else {
        start = Number(match[1]);
        end = match[2] === '' ? totalSize - 1 : Math.min(Number(match[2]), totalSize - 1);
      }

      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= totalSize || start > end) {
        res.writeHead(416, {
          'Content-Range': `bytes */${totalSize}`,
          'Content-Type': 'text/plain; charset=utf-8'
        });
        res.end('416 Requested Range Not Satisfiable');
        return;
      }

      const chunkSize = (end - start) + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${totalSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': contentType
      });

      if (req.method === 'HEAD') {
        res.end();
        return;
      }

      const stream = fs.createReadStream(filePath, { start, end });
      stream.pipe(res);
      stream.on('error', (streamErr) => {
        console.error('Stream error:', streamErr);
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('500 Internal Server Error');
        } else {
          res.destroy();
        }
      });
      return;
    }

    // Full file response
    res.writeHead(200, {
      'Content-Length': totalSize,
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes'
    });

    if (req.method === 'HEAD' || totalSize === 0) {
      res.end();
      return;
    }

    const stream = fs.createReadStream(filePath);
    stream.pipe(res);
    stream.on('error', (streamErr) => {
      console.error('Stream error:', streamErr);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('500 Internal Server Error');
      } else {
        res.destroy();
      }
    });
  });
});

if (require.main === module) {
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Commander Challenge App Server listening on http://127.0.0.1:${PORT}`);
    console.log(`Serving static files and Card-Forge assets from: ${ROOT_DIR}`);
  });
}

module.exports = { server, ROOT_DIR };
