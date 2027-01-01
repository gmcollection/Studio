// Dedicated, token-authenticated Streamable HTTP MCP endpoint for ChatGPT.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createPromptLabServer } from './promptlab-server.mjs';
import { extractBearerToken } from './auth.mjs';

const PORT = Number(process.env.PROMPTLAB_MCP_PORT || 8788);
const here = path.dirname(fileURLToPath(import.meta.url));
const tokenFile = path.join(here, '.promptlab-token');
let TOKEN = String(process.env.PROMPTLAB_MCP_TOKEN || '').trim();
if (!TOKEN) {
  try { TOKEN = fs.readFileSync(tokenFile, 'utf8').trim(); } catch {}
}
if (!TOKEN) {
  TOKEN = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(tokenFile, TOKEN, { mode: 0o600, flag: 'wx' });
}
if (TOKEN.length < 32) {
  console.error('PROMPTLAB_MCP_TOKEN harus minimal 32 karakter.');
  process.exit(1);
}
const safeEqual = (a, b) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
const failures = new Map();
function authorized(req) {
  const ip = req.headers['cf-connecting-ip'] || req.socket.remoteAddress || 'unknown';
  const f = failures.get(ip);
  if (f && f.count >= 10 && Date.now() - f.at < 15 * 60 * 1000) return false;
  const supplied = extractBearerToken(req.headers.authorization);
  if (safeEqual(supplied, TOKEN)) { failures.delete(ip); return true; }
  failures.set(ip, { count: (f?.count || 0) + 1, at: Date.now() });
  return false;
}
async function readBody(req) {
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1024 * 1024) throw new Error('Request body terlalu besar.');
    chunks.push(chunk);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined;
}
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname !== '/mcp') { res.writeHead(404).end(); return; }
  if (!authorized(req)) { res.writeHead(401, { 'WWW-Authenticate': 'Bearer' }).end(); return; }
  if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }).end(); return; }
  let body;
  try { body = await readBody(req); }
  catch (error) { res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: error.message })); return; }
  const mcp = createPromptLabServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => { transport.close(); mcp.close(); });
  try {
    await mcp.connect(transport);
    await transport.handleRequest(req, res, body);
  } catch (error) {
    console.error('[PromptLab MCP] request failed:', error.message);
    if (!res.headersSent) res.writeHead(500).end();
  }
});
server.listen(PORT, '127.0.0.1', () => {
  console.error(`PromptLab MCP listening on 127.0.0.1:${PORT}/mcp`);
  console.error('Expose this port only through an authenticated HTTPS tunnel.');
  console.error('Configure ChatGPT authentication as Bearer token; token is stored locally in .promptlab-token.');
});
