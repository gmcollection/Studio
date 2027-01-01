// Small, side-effect-free auth helper shared by the remote MCP server and tests.
export function extractBearerToken(header) {
  if (typeof header !== 'string') return '';
  const match = header.match(/^Bearer\s+(\S+)$/i);
  return match ? match[1] : '';
}
