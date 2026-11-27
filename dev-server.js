/**
 * Servidor local de desenvolvimento compatível com as rotas Serverless da Vercel (/api/*).
 * Carrega automaticamente variáveis do arquivo .env (se existir) e também serve ../app-diccao
 * para permitir testar o fluxo ponta a ponta (Página de Vendas -> Modal -> PIX -> Pós-Compra -> App).
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = parseInt(process.env.PORT || '3000', 10);
const SALES_ROOT = __dirname;
const APP_ROOT = path.resolve(__dirname, '..', 'app-diccao');

// Carrega .env simples caso exista
const envFile = path.join(SALES_ROOT, '.env');
if (fs.existsSync(envFile)) {
  const lines = fs.readFileSync(envFile, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) {
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
      if (!process.env[k]) process.env[k] = v;
    }
  }
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json'
};

function decorateVercelRes(res) {
  res.status = function (code) {
    res.statusCode = code;
    return res;
  };
  res.json = function (obj) {
    if (!res.headersSent) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
    }
    res.end(JSON.stringify(obj));
    return res;
  };
  return res;
}

const server = http.createServer(async (req, res) => {
  try {
    const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = decodeURIComponent(parsedUrl.pathname);

    // 1. Rotas Serverless /api/*
    if (pathname.startsWith('/api/')) {
      const routeName = pathname.slice('/api/'.length).replace(/\.js$/, '');
      if (!routeName || routeName.startsWith('_') || routeName.includes('..')) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: false, error: 'Rota não encontrada.' }));
      }
      const handlerPath = path.join(SALES_ROOT, 'api', `${routeName}.js`);
      if (!fs.existsSync(handlerPath)) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: false, error: 'Endpoint inexistente.' }));
      }

      req.query = Object.fromEntries(parsedUrl.searchParams.entries());
      decorateVercelRes(res);
      delete require.cache[require.resolve(handlerPath)];
      const handler = require(handlerPath);
      await handler(req, res);
      return;
    }

    // 2. Arquivos do ../app-diccao para teste local integrado
    if (pathname === '/app-diccao' || pathname.startsWith('/app-diccao/')) {
      const sub = pathname === '/app-diccao' || pathname === '/app-diccao/'
        ? 'index.html'
        : pathname.slice('/app-diccao/'.length);
      const target = path.resolve(APP_ROOT, sub);
      if (!target.startsWith(APP_ROOT) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        res.writeHead(404);
        return res.end('Not found');
      }
      const ext = path.extname(target).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      return fs.createReadStream(target).pipe(res);
    }

    // 3. Arquivos estáticos da Página de Vendas
    const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const filePath = path.resolve(SALES_ROOT, relPath);
    if (!filePath.startsWith(SALES_ROOT) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Página não encontrada');
    }

    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
    }
    res.end(JSON.stringify({ ok: false, error: 'Erro interno no servidor local.' }));
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Servidor local rodando em http://localhost:${PORT}`);
});
