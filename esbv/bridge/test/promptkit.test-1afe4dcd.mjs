// Jalankan: npm run test:prompt
import assert from 'node:assert/strict';
import { parseStoryboard, compactPrompt, planDuration, limitFor, cleanTranslation, stripChatLabel } from '../promptkit.mjs';
const lock = 'MASTER CONTINUITY LOCK — RAJA:\nKARAKTER: Pria Sunda 45 tahun.\nKOSTUM: Baju cokelat.\nLARANGAN VISUAL: modern.\n';
const board = `PROMPT ADEGAN 1 — GUNUNG\nDurasi: 0–10 detik.\nNarasi:\n"Inilah tanah Sumedang!"\nPrompt Dreamina:\n\ntext\n\nBuat video sinematik 10 detik.\nOPENING VISUAL:\nPegunungan berkabut.\nAUDIO:\nGamelan lembut.\nNARASI:\nSuara pria.\n${lock}\nNEGATIVE PROMPT:\nanime, cartoon, watermark.\n\nTransisi akhir: kabut.\n\nPROMPT ADEGAN 2 — RAJA\nPrompt Dreamina:\n\nADEGAN:\nRaja Sumedang berdiri gagah.\nAKSI:\nIa mengangkat dagu.\n${lock}\nNEGATIVE PROMPT:\nanime.\n`;
const sc = parseStoryboard(board);
assert.equal(sc.length, 2);
const a = compactPrompt(sc[0], { maxChars: 900 }).prompt, b = compactPrompt(sc[1], { maxChars: 900 }).prompt;
assert.ok(!/gamelan|suara pria|AUDIO|NARASI|MASTER|Buat video sinematik/i.test(a), 'prompt visual tidak boleh memuat audio/narasi/lock');
assert.ok(!/KONSISTENSI TOKOH/.test(a), 'adegan lanskap tidak boleh disisipi tokoh');
assert.ok(/KONSISTENSI TOKOH/.test(b) || /Raja/.test(b));
assert.ok(a.length <= 900 && b.length <= 900);
assert.deepEqual([planDuration(10).count, planDuration(10).each], [2, 5]);
assert.equal(limitFor('dreamina') > 500, true);
// label UI chat ("Claude merespons:") dan kalimat ganda tidak boleh ikut ke prompt generator video
const noisy = 'Claude merespons: Warm, lively interior of a modern family restaurant in Indonesia with brown wood accents. Warm, lively interior of a modern family restaurant in Indonesia with brown wood accents. A waiter in a dark shirt walks briskly across the dining room toward the cashier counter.';
const clean = cleanTranslation(noisy);
assert.ok(clean && !/merespons/i.test(clean), 'label UI dibuang');
assert.equal((clean.match(/Warm, lively interior/g) || []).length, 1, 'kalimat ganda dibuang');
assert.equal(stripChatLabel('Claude merespons: halo\nbaris dua'), 'halo\nbaris dua', 'baris tidak diratakan');
console.log('promptkit: semua tes lolos');
