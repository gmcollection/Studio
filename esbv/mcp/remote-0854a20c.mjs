// ESBV MCP (remote, Streamable HTTP) — untuk claude.ai / aplikasi Claude di HP lewat Cloudflare Tunnel.
// Hanya mendengarkan di 127.0.0.1; yang membuka ke internet adalah cloudflared.
// Autentikasi: token rahasia di dalam path URL  →  /t/<TOKEN>/mcp
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createServer, BRIDGE, ALLOW_PUBLISH } from './tools.mjs';

const PORT = Number(process.env.ESBV_MCP_PORT || 8787);
const here = path.dirname(fileURLToPath(import.meta.url));
const tokenFile = path.join(here, '.token');

let TOKEN = (process.env.ESBV_REMOTE_TOKEN || '').trim();
if (!TOKEN) {
  try { TOKEN = fs.readFileSync(tokenFile, 'utf8').trim(); } catch {}
}
if (!TOKEN) {
  TOKEN = crypto.randomBytes(24).toString('hex'); // 192 bit
  fs.writeFileSync(tokenFile, TOKEN, { mode: 0o600 });
}
if (TOKEN.length < 24) { console.error('ESBV_REMOTE_TOKEN terlalu pendek (min 24 karakter).'); process.exit(1); }

const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };

// pembatas laju sederhana per IP (tebakan token salah → blokir sementara)
const fails = new Map();
const blocked = (ip) => { const f = fails.get(ip); return f && f.n >= 10 && Date.now() - f.t < 15 * 60000; };
const noteFail = (ip) => { const f = fails.get(ip) || { n: 0, t: 0 }; f.n++; f.t = Date.now(); fails.set(ip, f); };

const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };

async function readBody(req, limit = 4 * 1024 * 1024) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > limit) throw new Error('body terlalu besar'); chunks.push(c); }
  const t = Buffer.concat(chunks).toString('utf8');
  return t ? JSON.parse(t) : undefined;
}

const server = http.createServer(async (req, res) => {
  const ip = req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '?';
  const url = new URL(req.url, 'http://127.0.0.1');
  const m = url.pathname.match(/^\/t\/([^/]+)\/mcp\/?$/);

  if (!m) { // jangan bocorkan apa pun
    if (url.pathname === '/') return send(res, 200, { ok: true });
    return send(res, 404, { error: 'not found' });
  }
  if (blocked(ip)) return send(res, 429, { error: 'terlalu banyak percobaan' });
  if (!same(m[1], TOKEN)) { noteFail(ip); return send(res, 404, { error: 'not found' }); }

  if (req.method !== 'POST') { // mode stateless: hanya POST
    res.writeHead(405, { Allow: 'POST' }); return res.end();
  }
  try {
    const body = await readBody(req);
    const mcp = createServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { transport.close(); mcp.close(); });
    await mcp.connect(transport);
    await transport.handleRequest(req, res, body);
  } catch (e) {
    console.error('[esbv-mcp] error:', e.message);
    if (!res.headersSent) send(res, 500, { jsonrpc: '2.0', error: { code: -32603, message: 'internal error' }, id: null });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.error(`[esbv-mcp remote] siap di 127.0.0.1:${PORT} · bridge=${BRIDGE} · publish=${ALLOW_PUBLISH ? 'AKTIF' : 'mati'}`);
  console.error(`Path rahasia:  /t/${TOKEN}/mcp`);
  console.error('Alamat connector = https://<domain-tunnel-kamu>' + `/t/${TOKEN}/mcp`);
});
