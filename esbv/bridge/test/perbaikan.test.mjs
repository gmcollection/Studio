// Menguji perbaikan: penyaring terjemahan, tombol Generate, input pemicu, kredit habis, batas diam.
import assert from 'node:assert/strict'; import http from 'node:http'; import os from 'node:os'; import path from 'node:path';
import { chromium } from 'playwright';
import { cleanTranslation } from '../promptkit.mjs';
import { genericWebGenerate } from '../capture.mjs';
const good = 'A young man in a brown shirt walks slowly across an open wooden pavilion, warm morning light, slow dolly in.';
assert.equal(cleanTranslation("I'm having a hard time fulfilling your request. Can I help you with something else instead?"), null);
assert.equal(cleanTranslation(good + '\n\nContinue refining your video prompt:\nGenerate camera movement and lighting variations\nTranslate another Indonesian video scene description'), good);
assert.equal(cleanTranslation('ChatGPT adalah AI dan dapat membuat kesalahan.'), null);
assert.equal(cleanTranslation('too short'), null);
console.log('✓ penyaring terjemahan');
process.env.ESBV_IDLE_MS = '9000';
process.env.ESBV_BOX_MS = '20000';
const pages = {
  lambat: `<div id=a>memuat...</div><script>setTimeout(()=>{a.innerHTML='<textarea placeholder=prompt></textarea><button onclick="document.body.append(\\' not enough credits\\')">Generate</button>'},9000)</script>`,
  tamu: `<nav><a>Login</a>\n<br><a>Sign up</a></nav><div>spinner</div>`,
  approval: `<div><textarea placeholder="prompt"></textarea><button onclick="document.body.append('insufficient credits')">Generate</button><button onclick="document.body.append('SALAH')">Ask Quality Generation approval settings</button></div>`,
  readonly: `<div><input type=text readonly style="width:300px" placeholder="prompt" onclick="this.outerHTML='<textarea placeholder=prompt></textarea>'"><button onclick="document.body.append(' not enough credits')">Generate</button></div>`,
  idle: `<div><textarea placeholder="prompt"></textarea><button onclick="document.body.append('ok')">Generate</button></div>`,
};
const srv = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(pages[q.url.slice(1)] || ''); }).listen(4398);
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
for (const [mode, expect] of [['approval', /^quota/], ['readonly', /^quota/], ['idle', /^idle/], ['lambat', /^quota/], ['tamu', /^login/]]) {
  const page = await browser.newPage();
  await assert.rejects(genericWebGenerate(page, { label: mode, url: 'http://127.0.0.1:4398/' + mode }, { prompt: 'adegan uji pegunungan pagi hari', outPath: path.join(os.tmpdir(), mode + '.mp4') }), e => expect.test(e.message) || (console.log(e.message), false));
  console.log('✓', mode); await page.close();
}
await browser.close(); srv.close();
