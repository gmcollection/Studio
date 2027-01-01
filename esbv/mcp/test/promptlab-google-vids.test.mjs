import assert from 'node:assert/strict';
import { optimizeGoogleVidsPrompt } from '../promptlab-server.mjs';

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
