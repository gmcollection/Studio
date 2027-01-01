import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { once } from 'node:events';

const TOKEN = 'test-token-for-promptlab-mcp-0123456789abcdef';
let child;
let port;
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

before(async () => {
  port = await freePort();
  child = spawn(process.execPath, ['promptlab-remote.mjs'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, PROMPTLAB_MCP_PORT: String(port), PROMPTLAB_MCP_TOKEN: TOKEN },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout.on('data', chunk => { output += chunk.toString(); });
  child.stderr.on('data', chunk => { output += chunk.toString(); });
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('MCP server exited early: ' + output);
    try {
      const response = await fetch('http://127.0.0.1:' + port + '/not-found');
      if (response.status === 401) return;
    } catch {}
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

test('remote MCP rejects missing and malformed Bearer credentials', async () => {
  for (const authorization of [undefined, 'Basic abc123', 'Bearer']) {
    const response = await fetch('http://127.0.0.1:' + port + '/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(authorization ? { authorization } : {}) },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {
        protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1.0' }
      } })
    });
    assert.equal(response.status, 401);
  }
});

test('remote MCP accepts valid Bearer token and exposes PromptLab capabilities', async () => {
  const response = await fetch('http://127.0.0.1:' + port + '/mcp', {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + TOKEN,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream'
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {
      protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'promptlab-test', version: '1.0' }
    } })
  });
  const raw = await response.text();
  assert.equal(response.status, 200, raw);
  const body = JSON.parse(raw);
  assert.equal(body.jsonrpc, '2.0');
  assert.equal(body.id, 1);
  assert.ok(body.result?.serverInfo?.name?.includes('promptlab'));
  assert.ok(body.result?.capabilities?.tools);
});
