// Dedicated OAuth 2.1-protected Streamable HTTP MCP endpoint for ChatGPT.
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createPromptLabServer } from './promptlab-server.mjs';
import { createPromptLabOAuth } from './oauth-server.mjs';
import { extractBearerToken } from './auth.mjs';

const PORT = Number(process.env.PROMPTLAB_MCP_PORT || 8788);
const here = path.dirname(fileURLToPath(import.meta.url));
const oauth = createPromptLabOAuth({
  here,
  password: process.env.PROMPTLAB_OAUTH_PASSWORD,
  signingKey: process.env.PROMPTLAB_OAUTH_SIGNING_KEY
});
const configuredPublicUrl = String(process.env.PROMPTLAB_PUBLIC_URL || '').replace(/\/$/, '');
if (configuredPublicUrl && !configuredPublicUrl.startsWith('https://')) {
  console.error('PROMPTLAB_PUBLIC_URL harus menggunakan HTTPS.');
  process.exit(1);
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
  const host = String(req.headers.host || '');
  const origin = configuredPublicUrl || (host.endsWith('.trycloudflare.com') ? 'https://' + host : 'http://' + host);
  const url = new URL(req.url, origin);

  try {
    const resource = origin + '/mcp';
    if (await oauth.handle(req, res, url, origin, resource)) return;
  } catch (error) {
    console.error('[PromptLab OAuth] request failed:', error.message);
    if (!res.headersSent) res.writeHead(400, { 'cache-control': 'no-store' }).end('Invalid OAuth request');
    return;
  }

  if (url.pathname !== '/mcp') { res.writeHead(404).end(); return; }
  if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }).end(); return; }

  const token = extractBearerToken(req.headers.authorization);
  const claims = oauth.verifyAccessToken(token, resource, origin);
  if (!claims) {
    res.writeHead(401, {
      'WWW-Authenticate': 'Bearer resource_metadata="' + origin + '/.well-known/oauth-protected-resource/mcp", scope="promptlab"',
      'cache-control': 'no-store'
    }).end();
    return;
  }

  let body;
  try { body = await readBody(req); }
  catch (error) {
    res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: error.message }));
    return;
  }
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
  console.error('OAuth 2.1 authorization endpoints are enabled.');
  console.error('Owner password file: .promptlab-oauth-password (keep private).');
});
