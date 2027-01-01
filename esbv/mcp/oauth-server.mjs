// Minimal single-owner OAuth 2.1 authorization server for the PromptLab-only MCP endpoint.
// Uses Authorization Code + PKCE S256, DCR, short-lived signed access tokens, and a local owner password.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const b64u = (value) => Buffer.from(value).toString('base64url');
const safeEqual = (a, b) => {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
const random = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
const html = (s) => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const form = (body) => new URLSearchParams(body);
const json = (res, status, data) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'pragma': 'no-cache' });
  res.end(JSON.stringify(data));
  return true;
};

export function createPromptLabOAuth({ here, password, signingKey }) {
  const clientsPath = path.join(here, '.promptlab-oauth-clients.json');
  const keyPath = path.join(here, '.promptlab-oauth-signing-key');
  const passwordPath = path.join(here, '.promptlab-oauth-password');
  let ownerPassword = password || '';
  if (!ownerPassword) {
    try { ownerPassword = fs.readFileSync(passwordPath, 'utf8').trim(); } catch {}
  }
  if (!ownerPassword) {
    ownerPassword = random(32);
    fs.writeFileSync(passwordPath, ownerPassword, { flag: 'wx', mode: 0o600 });
  }
  let key = signingKey || '';
  if (!key) {
    try { key = fs.readFileSync(keyPath, 'utf8').trim(); } catch {}
  }
  if (!key) {
    key = random(48);
    fs.writeFileSync(keyPath, key, { flag: 'wx', mode: 0o600 });
  }
  if (Buffer.byteLength(ownerPassword) < 32 || Buffer.byteLength(key) < 32) {
    throw new Error('OAuth password dan signing key wajib minimal 32 byte.');
  }

  let clients = {};
  try { clients = JSON.parse(fs.readFileSync(clientsPath, 'utf8')); } catch {}
  const codes = new Map();
  const transactions = new Map();
  const loginFailures = new Map();

  const saveClients = () => {
    const tmp = clientsPath + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(clients, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, clientsPath);
  };
  const sign = (payload) => {
    const header = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const body = b64u(JSON.stringify(payload));
    const input = header + '.' + body;
    const sig = crypto.createHmac('sha256', key).update(input).digest('base64url');
    return input + '.' + sig;
  };
  const verify = (token, audience, issuer) => {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return null;
    const input = parts[0] + '.' + parts[1];
    const expected = crypto.createHmac('sha256', key).update(input).digest('base64url');
    if (!safeEqual(parts[2], expected)) return null;
    let payload;
    try { payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')); } catch { return null; }
    const now = Math.floor(Date.now() / 1000);
    if (payload.iss !== issuer || payload.aud !== audience || !Number.isFinite(payload.exp) || payload.exp <= now || payload.nbf > now) return null;
    if (typeof payload.scope !== 'string' || !payload.scope.split(' ').includes('promptlab')) return null;
    return payload;
  };

  async function handle(req, res, url, origin, resourceUrl) {
    if (req.method === 'GET' && (url.pathname === '/.well-known/oauth-protected-resource' || url.pathname === '/.well-known/oauth-protected-resource/mcp')) {
      return json(res, 200, {
        resource: resourceUrl,
        authorization_servers: [origin],
        scopes_supported: ['promptlab'],
        bearer_methods_supported: ['header'],
        resource_documentation: 'https://github.com/gmcollection/Studio/tree/main/esbv/mcp'
      });
    }
    if (req.method === 'GET' && url.pathname === '/.well-known/oauth-authorization-server') {
      return json(res, 200, {
        issuer: origin,
        authorization_endpoint: origin + '/oauth/authorize',
        token_endpoint: origin + '/oauth/token',
        registration_endpoint: origin + '/oauth/register',
        response_types_supported: ['code'],
        response_modes_supported: ['query'],
        grant_types_supported: ['authorization_code'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'],
        scopes_supported: ['promptlab'],
        authorization_response_iss_parameter_supported: true
      });
    }
    if (req.method === 'POST' && url.pathname === '/oauth/register') {
      const registration = await readRegistration(req);
      const redirectUris = registration.redirect_uris;
      const grants = registration.grant_types || ['authorization_code'];
      const responseTypes = registration.response_types || ['code'];
      const authMethod = registration.token_endpoint_auth_method || 'none';
      if (!Array.isArray(redirectUris) || redirectUris.length < 1 || redirectUris.length > 10 ||
          redirectUris.some(uri => typeof uri !== 'string' || !isAllowedRedirect(uri)) ||
          !Array.isArray(grants) || grants.some(value => value !== 'authorization_code') || !grants.includes('authorization_code') ||
          !Array.isArray(responseTypes) || responseTypes.some(value => value !== 'code') || !responseTypes.includes('code') ||
          authMethod !== 'none') {
        return json(res, 400, { error: 'invalid_redirect_uri' });
      }
      const clientId = 'promptlab-' + random(24);
      clients[clientId] = {
        client_id: clientId,
        client_name: String(registration.client_name || 'ChatGPT').slice(0, 120),
        redirect_uris: redirectUris,
        grant_types: ['authorization_code'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none'
      };
      saveClients();
      return json(res, 201, clients[clientId]);
    }
    if (req.method === 'GET' && url.pathname === '/oauth/authorize') {
      const p = url.searchParams;
      const client = clients[p.get('client_id')];
      const redirectUri = p.get('redirect_uri') || '';
      const challenge = p.get('code_challenge') || '';
      const state = p.get('state') || '';
      const resource = p.get('resource') || '';
      if (!client || !client.redirect_uris.includes(redirectUri) || p.get('response_type') !== 'code' ||
          p.get('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43,128}$/.test(challenge) ||
          !state || state.length > 1024 || resource !== resourceUrl) {
        return json(res, 400, { error: 'invalid_request', error_description: 'Parameter OAuth tidak valid atau resource tidak cocok.' });
      }
      const transactionId = random(24);
      transactions.set(transactionId, {
        clientId: client.client_id, redirectUri, challenge, state, resource,
        scope: (p.get('scope') || 'promptlab').split(' ').filter(x => x === 'promptlab').join(' ') || 'promptlab',
        createdAt: Date.now()
      });
      const page = '<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Otorisasi EFAST PromptLab</title><style>body{font:16px system-ui;background:#f4f6f8;display:grid;min-height:100vh;place-items:center;margin:0}.box{background:white;padding:28px;border-radius:16px;max-width:420px;width:calc(100% - 56px);box-shadow:0 8px 32px #0001}input,button{box-sizing:border-box;width:100%;padding:12px;margin-top:12px;border:1px solid #bbb;border-radius:8px}button{background:#111827;color:white;border:0;font-weight:600;cursor:pointer}.muted{color:#555;font-size:14px}</style><main class="box"><h2>Hubungkan EFAST PromptLab</h2><p>Masukkan kata sandi pemilik lokal untuk memberi ChatGPT akses ke enam alat PromptLab.</p><p class="muted">Akses ini tidak memberi izin untuk menerbitkan konten atau mengelola akun media sosial.</p><form method="post" action="/oauth/authorize/consent"><input type="hidden" name="transaction_id" value="' + html(transactionId) + '"><label>Kata sandi pemilik</label><input type="password" name="password" required autocomplete="current-password"><button type="submit">Setujui dan hubungkan</button></form></main></html>';
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'", 'x-content-type-options': 'nosniff' });
      res.end(page);
      return true;
    }
    if (req.method === 'POST' && url.pathname === '/oauth/authorize/consent') {
      const p = await readForm(req);
      const id = p.get('transaction_id') || '';
      const tx = transactions.get(id);
      if (!tx || Date.now() - tx.createdAt > 5 * 60 * 1000) {
        transactions.delete(id);
        return json(res, 400, { error: 'invalid_request', error_description: 'Sesi otorisasi kedaluwarsa. Ulangi koneksi.' });
      }
      const ip = req.headers['cf-connecting-ip'] || req.socket.remoteAddress || 'unknown';
      const fail = loginFailures.get(ip);
      if (fail && fail.count >= 8 && Date.now() - fail.at < 15 * 60 * 1000) return json(res, 429, { error: 'temporarily_locked' });
      if (!safeEqual(p.get('password') || '', ownerPassword)) {
        loginFailures.set(ip, { count: (fail?.count || 0) + 1, at: Date.now() });
        return json(res, 401, { error: 'access_denied', error_description: 'Kata sandi tidak benar. Tutup halaman dan ulangi proses koneksi.' });
      }
      loginFailures.delete(ip);
      transactions.delete(id);
      const code = random(32);
      codes.set(code, { ...tx, createdAt: Date.now() });
      const target = new URL(tx.redirectUri);
      target.searchParams.set('code', code);
      target.searchParams.set('state', tx.state);
      target.searchParams.set('iss', origin);
      res.writeHead(302, { location: target.toString(), 'cache-control': 'no-store' });
      res.end();
      return true;
    }
    if (req.method === 'POST' && url.pathname === '/oauth/token') {
      const p = await readForm(req);
      if (p.get('grant_type') !== 'authorization_code') return json(res, 400, { error: 'unsupported_grant_type' });
      const code = p.get('code') || '';
      const entry = codes.get(code);
      if (!entry || Date.now() - entry.createdAt > 60 * 1000) return json(res, 400, { error: 'invalid_grant' });
      if (p.get('client_id') !== entry.clientId || p.get('redirect_uri') !== entry.redirectUri ||
          p.get('resource') !== entry.resource || !clients[entry.clientId] ||
          !safeEqual(crypto.createHash('sha256').update(p.get('code_verifier') || '').digest('base64url'), entry.challenge)) {
        return json(res, 400, { error: 'invalid_grant' });
      }
      codes.delete(code);
      const now = Math.floor(Date.now() / 1000);
      const accessToken = sign({
        iss: origin, aud: entry.resource, sub: 'local-owner',
        iat: now, nbf: now, exp: now + 3600,
        scope: entry.scope, jti: random(16)
      });
      return json(res, 200, { access_token: accessToken, token_type: 'Bearer', expires_in: 3600, scope: entry.scope });
    }
    if (req.method === 'GET' && url.pathname === '/oauth/health') {
      return json(res, 200, { ok: true, authorization_server: 'promptlab-local-oauth', clients: Object.keys(clients).length });
    }
    return false;
  }

  function isAllowedRedirect(uri) {
    try {
      const u = new URL(uri);
      return !u.username && !u.password && !u.hash && (u.protocol === 'https:' || (u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)));
    } catch { return false; }
  }
  async function readRawBody(req) {
    const chunks = []; let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 32 * 1024) throw new Error('OAuth request body too large.');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString('utf8');
  }
  async function readForm(req) { return form(await readRawBody(req)); }
  async function readRegistration(req) {
    const raw = await readRawBody(req);
    if ((req.headers['content-type'] || '').includes('application/json')) {
      try { return JSON.parse(raw); } catch { return {}; }
    }
    const p = new URLSearchParams(raw);
    let redirectUris = [];
    try { redirectUris = JSON.parse(p.get('redirect_uris') || '[]'); } catch {}
    return { client_name: p.get('client_name'), redirect_uris: redirectUris };
  }
  return {
    handle,
    verifyAccessToken: verify,
    getPasswordPath: () => passwordPath
  };
}
