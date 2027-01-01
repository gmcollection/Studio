// ESBV MCP (stdio) — untuk Claude Desktop / Claude Code di PC yang sama dengan bridge.
// PENTING: jangan console.log() ke stdout (itu saluran protokol). Pakai console.error().
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer, BRIDGE, ALLOW_PUBLISH } from './tools.mjs';

await createServer().connect(new StdioServerTransport());
console.error(`[esbv-mcp] siap · bridge=${BRIDGE} · publish=${ALLOW_PUBLISH ? 'AKTIF' : 'mati'}`);
