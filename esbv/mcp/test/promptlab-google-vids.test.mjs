import assert from 'node:assert/strict';
import { optimizeGoogleVidsPrompt } from '../promptlab-server.mjs';
import { extractBearerToken } from '../auth.mjs';

const out = optimizeGoogleVidsPrompt({
  prompt: 'Visualisasi suasana fajar di tepi pantai.',
  narration: 'Assalamu’alaikum, mari kita berdoa.',
  onScreenText: 'DOA PAGI',
  aspect: '16:9',
  durationSeconds: 30,
  clipDurationSeconds: 10
});
assert.match(out, /suara manusia yang terdengar jelas/);
assert.match(out, /Assalamu’alaikum, mari kita berdoa\./);
assert.match(out, /DOA PAGI/);
assert.match(out, /3 klip berurutan/);
assert.match(out, /frame terakhir klip sebelumnya/);
assert.throws(() => optimizeGoogleVidsPrompt({ prompt: '' }), /wajib diisi/);
console.log('PromptLab Google Vids MCP: tests passed');

// Authorization header parsing must accept standard Bearer syntax and reject malformed values.
assert.equal(extractBearerToken('Bearer abc123'), 'abc123');
assert.equal(extractBearerToken('bearer abc123'), 'abc123');
assert.equal(extractBearerToken('Basic abc123'), '');
assert.equal(extractBearerToken(undefined), '');
// Output must contain real line breaks, not the two-character sequence \\ and n.
assert.ok(out.includes('\nTUJUAN VISUAL'));
assert.ok(!out.includes('\\nTUJUAN VISUAL'));
