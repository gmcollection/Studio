// Jalankan: npm run test:capture   (butuh ffmpeg + playwright chromium)
// Membuktikan adapter mengambil hasil generate BARU, bukan video contoh/galeri di halaman.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { genericWebGenerate } from '../capture.mjs';
import { startMock, PORT } from './mock-provider.mjs';
const mock = startMock(); const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined }); let failed = 0;
const prompt = 'Pemandangan pegunungan Sumedang pada pagi hari dengan kabut tipis. Kamera aerial maju perlahan.\nTanpa teks.';
const same = (a, b) => fs.readFileSync(a).equals(fs.readFileSync(b));
async function run(name, mode, check) {
  const ctx = await browser.newContext(); const page = await ctx.newPage();
  const out = path.join(os.tmpdir(), `esbv-test-${mode}.webm`); try { fs.unlinkSync(out); } catch {}
  try { await check(await genericWebGenerate(page, { label: 'Mock', url: `http://127.0.0.1:${PORT}/?mode=${mode}` }, { prompt, outPath: out, aspect: '9:16', durationSec: 5, log: m => console.log('   ·', m) }).catch(e => ({ error: e })), out); console.log('✓', name); }
  catch (e) { failed++; console.log('✗', name, '—', e.message); }
  await ctx.close();
}
await run('mengambil klip HASIL (bukan galeri) dan terverifikasi lewat gema prompt', 'ok', (r, out) => {
  assert.ok(!r.error, r.error?.message); assert.equal(r.verified, 'prompt-echo');
  assert.ok(same(out, path.join(mock.dir, 'gen.webm')), 'file yang diunduh bukan hasil generate');
  for (const n of ['show1', 'show2', 'show3']) assert.ok(!same(out, path.join(mock.dir, n + '.webm')), 'mengunduh video galeri ' + n);
});
await run('tanpa gema prompt → diterima tetapi ditandai belum terverifikasi', 'noecho', (r, out) => {
  assert.ok(!r.error, r.error?.message); assert.equal(r.verified, 'new-media-only'); assert.ok(same(out, path.join(mock.dir, 'gen.webm')));
});
await browser.close(); mock.close();
console.log(failed ? `\n${failed} tes GAGAL` : '\nSemua tes lolos'); process.exit(failed ? 1 : 0);
