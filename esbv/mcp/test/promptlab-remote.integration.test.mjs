import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { once } from 'node:events';
import crypto from 'node:crypto';

const PASSWORD = 'test-owner-password-for-promptlab-oauth-0123456789';
const SIGNING_KEY = 'test-signing-key-for-promptlab-oauth-0123456789';
let child;
let port;
let origin;
let output = '';

async function freePort() {
  const socket = net.createServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const address = socket.address();
  socket.close();
  await once(socket, 'close');
  return address.port;
}
const postForm = async (url, data) => {
  try {
    return await fetch(url, {
      method: 'POST', redirect: 'manual',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(data)
    });
  } catch (error) {
    throw new Error('POST ' + url + ' failed: ' + error.message + '\\nchildExit=' + child?.exitCode + '\\n' + output);
  }
};

before(async () => {
  port = await freePort();
  origin = 'http://127.0.0.1:' + port;
  child = spawn(process.execPath, ['promptlab-remote.mjs'], {
    cwd: new URL('..', import.meta.url),
    env: {
      ...process.env,
      PROMPTLAB_MCP_PORT: String(port),
      PROMPTLAB_OAUTH_PASSWORD: PASSWORD,
      PROMPTLAB_OAUTH_SIGNING_KEY: SIGNING_KEY
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout.on('data', chunk => { output += chunk.toString(); });
  child.stderr.on('data', chunk => { output += chunk.toString(); });
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('MCP server exited early: ' + output);
    if (output.includes('PromptLab MCP listening on')) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('MCP server did not become ready: ' + output);
});

after(async () => {
  if (child && child.exitCode === null) {
    child.kill('SIGTERM');
    await Promise.race([once(child, 'exit'), new Promise(resolve => setTimeout(resolve, 2000))]);
  }
});

test('publishes protected-resource and OAuth authorization-server metadata', async () => {
  const resource = await fetch(origin + '/.well-known/oauth-protected-resource');
  assert.equal(resource.status, 200);
  const resourceData = await resource.json();
  assert.equal(resourceData.resource, origin + '/mcp');
  assert.deepEqual(resourceData.authorization_servers, [origin]);
  assert.deepEqual(resourceData.scopes_supported, ['promptlab']);
  const pathResource = await fetch(origin + '/.well-known/oauth-protected-resource/mcp');
  assert.equal(pathResource.status, 200);
  assert.equal((await pathResource.json()).resource, origin + '/mcp');

  const auth = await fetch(origin + '/.well-known/oauth-authorization-server');
  assert.equal(auth.status, 200);
  const authData = await auth.json();
  assert.equal(authData.authorization_endpoint, origin + '/oauth/authorize');
  assert.equal(authData.token_endpoint, origin + '/oauth/token');
  assert.equal(authData.registration_endpoint, origin + '/oauth/register');
  assert.deepEqual(authData.code_challenge_methods_supported, ['S256']);
  assert.deepEqual(authData.token_endpoint_auth_methods_supported, ['none']);
});

test('rejects unauthenticated MCP requests with RFC 9728 resource metadata challenge', async () => {
  for (const authorization of [undefined, 'Basic abc123', 'Bearer']) {
    const response = await fetch(origin + '/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(authorization ? { authorization } : {}) },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {
        protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1.0' }
      } })
    });
    assert.equal(response.status, 401);
    assert.match(response.headers.get('www-authenticate') || '', /oauth-protected-resource\/mcp/);
  }
});

test('completes DCR, authorization-code PKCE, token exchange, and authenticated MCP initialize', async () => {
  const redirectUri = 'https://client.example/callback';
  const registration = await fetch(origin + '/oauth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      client_name: 'PromptLab Integration Test',
      redirect_uris: [redirectUri],
      grant_types: ['authorization_code'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none'
    })
  });
  assert.equal(registration.status, 201);
  const client = await registration.json();

  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const state = 'test-state-' + crypto.randomBytes(8).toString('hex');
  const authorizeUrl = new URL(origin + '/oauth/authorize');
  for (const [key, value] of Object.entries({
    response_type: 'code',
    client_id: client.client_id,
    redirect_uri: redirectUri,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
    resource: origin + '/mcp',
    scope: 'promptlab'
  })) authorizeUrl.searchParams.set(key, value);

  const page = await fetch(authorizeUrl);
  assert.equal(page.status, 200);
  const pageHtml = await page.text();
  const tx = pageHtml.match(/name="transaction_id" value="([^"]+)"/)?.[1];
  assert.ok(tx, 'authorization form includes transaction identifier');

  const consent = await postForm(origin + '/oauth/authorize/consent', {
    transaction_id: tx,
    password: PASSWORD
  });
  assert.equal(consent.status, 302);
  const callback = new URL(consent.headers.get('location'));
  assert.equal(callback.origin + callback.pathname, redirectUri);
  assert.equal(callback.searchParams.get('state'), state);
  assert.equal(callback.searchParams.get('iss'), origin);
  const code = callback.searchParams.get('code');
  assert.ok(code);

  const tokenResponse = await postForm(origin + '/oauth/token', {
    grant_type: 'authorization_code',
    code,
    client_id: client.client_id,
    redirect_uri: redirectUri,
    code_verifier: verifier,
    resource: origin + '/mcp'
  });
  assert.equal(tokenResponse.status, 200);
  const tokenData = await tokenResponse.json();
  assert.equal(tokenData.token_type, 'Bearer');
  assert.equal(tokenData.scope, 'promptlab');
  const decoded = JSON.parse(Buffer.from(tokenData.access_token.split('.')[1], 'base64url').toString('utf8'));
  assert.equal(decoded.aud, origin + '/mcp');
  assert.ok(tokenData.access_token);

  const mcp = await fetch(origin + '/mcp', {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + tokenData.access_token,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream'
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'initialize', params: {
      protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'promptlab-test', version: '1.0' }
    } })
  });
  const raw = await mcp.text();
  assert.equal(mcp.status, 200, raw);
  const body = JSON.parse(raw);
  assert.equal(body.id, 7);
  assert.ok(body.result?.serverInfo?.name?.includes('promptlab'));
  assert.ok(body.result?.capabilities?.tools);
});


test('rejects an authorization-code exchange with an incorrect PKCE verifier', async () => {
  const redirectUri = 'https://client.example/pkce-callback';
  const registration = await fetch(origin + '/oauth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: 'PKCE negative test', redirect_uris: [redirectUri] })
  });
  assert.equal(registration.status, 201);
  const client = await registration.json();
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const authorizeUrl = new URL(origin + '/oauth/authorize');
  for (const [key, value] of Object.entries({
    response_type: 'code', client_id: client.client_id, redirect_uri: redirectUri,
    code_challenge: challenge, code_challenge_method: 'S256',
    state: 'pkce-negative-state', resource: origin + '/mcp', scope: 'promptlab'
  })) authorizeUrl.searchParams.set(key, value);
  const page = await fetch(authorizeUrl);
  const pageHtml = await page.text();
  const tx = pageHtml.match(/name="transaction_id" value="([^"]+)"/)?.[1];
  assert.ok(tx);
  const consent = await postForm(origin + '/oauth/authorize/consent', { transaction_id: tx, password: PASSWORD });
  assert.equal(consent.status, 302);
  const code = new URL(consent.headers.get('location')).searchParams.get('code');
  const exchange = await postForm(origin + '/oauth/token', {
    grant_type: 'authorization_code', code, client_id: client.client_id,
    redirect_uri: redirectUri, code_verifier: 'wrong-verifier', resource: origin + '/mcp'
  });
  assert.equal(exchange.status, 400);
  assert.equal((await exchange.json()).error, 'invalid_grant');
});

test('rejects unsafe redirect URI', async () => {
  const badRedirect = await fetch(origin + '/oauth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: 'Unsafe client', redirect_uris: ['https://evil.example/callback', 'javascript:alert(1)'] })
  });
  assert.equal(badRedirect.status, 400);
});
