// Uji driver browser ASLI (realDriver.follow) terhadap halaman tiruan lokal: tombol muncul terlambat,
// tombol saran milik akun lain (decoy) tidak boleh diklik, belum login terdeteksi, diagnosa saat tombol tidak ada.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
let chromium;
try { ({ chromium } = await import('playwright')); } catch { console.log('follow-driver: DILEWATI (playwright belum terpasang)'); process.exit(0); }
let browser;
try { browser = await chromium.launch({ headless: true }); } catch (e) { console.log('follow-driver: DILEWATI (chromium belum terpasang: npm run install-browser)'); process.exit(0); }
const { realDriver } = await import('../growth.mjs');

const flip = (sel, from, to, extra = '') => `<script>document.addEventListener('click',e=>{const b=e.target.closest('${sel}');if(b&&b.dataset.me){b.dataset.clicked='1';b.firstChild&&(b.textContent='${to}');${extra}}else if(b){b.dataset.clicked='1'}})</script>`;
const PAGES = {
  '/ig-ok': `<header><div role="button" tabindex="0">Message</div><span id="slot"></span></header><main><div role="button" data-decoy="1">Follow</div></main>
    <script>setTimeout(()=>{const d=document.createElement('div');d.setAttribute('role','button');d.dataset.me='1';d.textContent='Follow';document.getElementById('slot').append(d)},3500)</script>${flip('[role=button]', 'Follow', 'Following')}`,
  '/ig-already': `<header><div role="button">Following</div></header>`,
  '/ig-out': `<header><a href="/accounts/login/">Log in</a></header><main><input name="username"><input name="password" type="password"></main>`,
  '/ig-none': `<header><div role="button">Edit profile</div><div role="button">Message</div></header>`,
  '/tt-ok': `<div data-e2e="user-page"><span id="slot"></span></div><script>setTimeout(()=>{const b=document.createElement('button');b.dataset.e2e='follow-button';b.dataset.me='1';b.textContent='Follow';document.getElementById('slot').append(b)},4000)</script>${flip('button', 'Follow', 'Following')}`,
  '/x-ok': `<div data-testid="primaryColumn"><button data-testid="123-follow" data-me="1"><span>Follow</span></button></div><aside><button data-testid="456-follow" data-decoy="1"><span>Follow</span></button></aside>${flip('button', 'Follow', 'Following', "b.setAttribute('data-testid','123-unfollow');")}`,
  '/x-out': `<a data-testid="loginButton" href="#">Log in</a><div data-testid="primaryColumn"><div>Selamat datang</div></div>`,
  '/yt-ok': `<ytd-subscribe-button-renderer><button data-me="1">Subscribe</button></ytd-subscribe-button-renderer>${flip('button', 'Subscribe', 'Subscribed')}`,
  '/fb-ok': `<div role="main"><div role="button" data-me="1">Follow</div></div>${flip('[role=button]', 'Follow', 'Following')}`,
};
PAGES['/ig-anchor'] = `<div id="app"><div><div><h2>uji</h2><div role="button">Follow</div></div></div><section><div><span>akun.saran1</span><div role="button" data-decoy="1">Follow</div></div><div><span>akun.saran2</span><div role="button" data-decoy="1">Follow</div></div></section></div>${flip('[role=button]', 'Follow', 'Following')}`.replace('<div role="button">Follow</div>', '<div role="button" data-me="1">Follow</div>');
PAGES['/ig-modal'] = `<div role="dialog"><div>Turn on notifications?</div><button id="nn">Not Now</button></div><header><div role="button" data-me="1" style="display:none" id="f">Follow</div></header>
  <script>document.getElementById('nn').onclick=()=>{document.querySelector('[role=dialog]').remove();document.getElementById('f').style.display='block'}</script>${flip('[role=button]', 'Follow', 'Following')}`;
PAGES['/ig-many'] = `<div><span>uji</span></div><section><div role="button" data-decoy="1">Follow</div><div role="button" data-decoy="1">Follow</div></section>`;
const srv = createServer((req, res) => { const h = PAGES[req.url.split('?')[0]]; if (!h) return res.writeHead(404).end(); res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(`<!doctype html><title>t</title><body>${h}</body>`); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${srv.address().port}`;
const ctx = await browser.newContext(); const page = await ctx.newPage();
const run = (platform, p, o = {}) => realDriver.follow(page, platform, { handle: 'uji', url: base + p }, o);
const decoyClicked = () => page.evaluate(() => !!document.querySelector('[data-decoy][data-clicked]'));
try {
  let r = await run('instagram', '/ig-ok', { dryRun: true });
  assert.equal(r.result, 'dry_ok', 'tombol yang muncul terlambat (3,5 dtk) harus ditunggu: ' + JSON.stringify(r));
  r = await run('instagram', '/ig-ok');
  assert.equal(r.result, 'followed'); assert.equal(await decoyClicked(), false, 'tombol Follow akun saran tidak boleh diklik');
  assert.equal((await run('instagram', '/ig-already')).result, 'already');
  r = await run('instagram', '/ig-out'); assert.equal(r.result, 'login_required'); assert.ok(r.shot && fs.existsSync(r.shot), 'screenshot bukti harus tersimpan');
  r = await run('instagram', '/ig-none'); assert.equal(r.result, 'no_button'); assert.ok(/Edit profile/.test(r.note), 'catatan harus memuat daftar tombol yang terlihat'); assert.ok(r.labels.includes('Message'));
  r = await run('instagram', '/ig-anchor'); assert.equal(r.result, 'followed', 'tanpa tag header: tombol sewadah dengan nama akun harus ketemu: ' + JSON.stringify(r)); assert.equal(await decoyClicked(), false, 'tombol akun saran tidak boleh diklik');
  r = await run('instagram', '/ig-modal'); assert.equal(r.result, 'followed', 'popup "Not Now" harus ditutup dulu: ' + JSON.stringify(r));
  r = await run('instagram', '/ig-many'); assert.equal(r.result, 'no_button', 'beberapa tombol Follow ambigu → jangan klik apa pun'); assert.equal(await decoyClicked(), false);
  assert.equal((await run('tiktok', '/tt-ok')).result, 'followed');
  r = await run('x', '/x-ok'); assert.equal(r.result, 'followed'); assert.equal(await decoyClicked(), false, 'follow di sidebar X tidak boleh diklik');
  assert.equal((await run('x', '/x-out')).result, 'login_required');
  assert.equal((await run('youtube', '/yt-ok')).result, 'followed');
  assert.equal((await run('facebook', '/fb-ok')).result, 'followed');
  console.log('follow-driver OK: tombol terlambat ditunggu, decoy tidak diklik, belum-login terdeteksi, diagnosa + screenshot');
} finally { await browser.close(); srv.close(); fs.rmSync(new URL('../growth-data/debug', import.meta.url), { recursive: true, force: true }); try { fs.rmdirSync(new URL('../growth-data', import.meta.url)); } catch {} }
