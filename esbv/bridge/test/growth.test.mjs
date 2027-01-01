import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import { parseCount, parseProfileUrl, unwrapRedirect, extractFromText, toCandidates, scoreCandidate, cleanSettings, csvCell, HARD_MAX, createGrowthApi } from '../growth.mjs';

// ---- fungsi murni ----
assert.equal(parseCount('1,2 jt pengikut'), 1200000);
assert.equal(parseCount('12.5K Followers'), 12500);
assert.equal(parseCount('12.500 pengikut'), 12500);
assert.equal(parseCount('3.4M subscribers'), 3400000);
assert.equal(parseCount('tidak ada angka'), null);

assert.deepEqual(parseProfileUrl('tiktok', 'https://www.tiktok.com/@gmc.store/video/123'), { platform: 'tiktok', handle: 'gmc.store', url: 'https://www.tiktok.com/@gmc.store' });
assert.equal(parseProfileUrl('instagram', 'https://www.instagram.com/p/ABC123/'), null);
assert.equal(parseProfileUrl('instagram', 'https://www.instagram.com/explore/'), null);
assert.equal(parseProfileUrl('instagram', 'https://www.instagram.com/tactical.id/?hl=id').handle, 'tactical.id');
assert.equal(parseProfileUrl('youtube', 'https://www.youtube.com/@Tactical-ID/videos').url, 'https://www.youtube.com/@Tactical-ID');
assert.equal(parseProfileUrl('youtube', 'https://www.youtube.com/watch?v=abc'), null);
assert.equal(parseProfileUrl('x', 'https://twitter.com/home'), null);
assert.equal(parseProfileUrl('x', 'https://twitter.com/abc_def').url, 'https://x.com/abc_def');
assert.equal(parseProfileUrl('facebook', 'https://www.facebook.com/profile.php?id=1'), null);
assert.equal(parseProfileUrl('facebook', 'https://m.facebook.com/TacticalStoreID/').handle, 'TacticalStoreID');
assert.equal(parseProfileUrl('tiktok', 'https://evil.com/@x'), null);

const wrapped = '//duckduckgo.com/l/?uddg=' + encodeURIComponent('https://www.instagram.com/celana.pdl/') + '&rut=1';
assert.equal(unwrapRedirect(wrapped), 'https://www.instagram.com/celana.pdl/');
assert.equal(parseProfileUrl('instagram', wrapped).handle, 'celana.pdl');
const bingWrapped = 'https://www.bing.com/ck/a?!&&p=abc&u=a1' + Buffer.from('https://www.instagram.com/warungmakanmoy/').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') + '&ntb=1';
assert.equal(unwrapRedirect(bingWrapped), 'https://www.instagram.com/warungmakanmoy/');
assert.equal(parseProfileUrl('instagram', bingWrapped).handle, 'warungmakanmoy');
assert.equal(extractFromText('instagram', 'Celana PDL Store (@celana.pdl) • Instagram photos').handle, 'celana.pdl');

const cands = toCandidates('instagram', [
  { href: 'https://www.instagram.com/p/Zzz/', text: 'Toko PDL Tactical (@pdl.tactical) • Instagram', ctx: '12,5 rb pengikut · seragam tactical PDL' },
  { href: wrapped, text: 'Celana PDL', ctx: 'celana tactical murah' },
]);
assert.equal(cands.length, 2);
assert.equal(cands.find((c) => c.handle === 'pdl.tactical').followers, 12500);

const terms = ['celana tactical', 'pakaian PDL'];
const near = scoreCandidate({ handle: 'pdl.tactical', name: 'Toko PDL Tactical', snippet: 'celana tactical PDL murah', hits: 2 }, terms);
const far = scoreCandidate({ handle: 'resep.enak', name: 'Resep Enak', snippet: 'masak kue', hits: 1 }, terms);
assert.ok(near >= 50, 'akun mirip harus skor tinggi: ' + near);
assert.ok(far <= 5, 'akun tak relevan harus skor rendah: ' + far);

const cs = cleanSettings({ dailyCap: { instagram: 9999, tiktok: -5 }, delayMinSec: 1, delayMaxSec: 2, hourFrom: 22, hourTo: 3, ownHandles: ['@GMCstore.id', ' gmcstore.id '] });
assert.equal(cs.dailyCap.instagram, HARD_MAX.instagram, 'batas keras tidak boleh dilewati');
assert.equal(cs.dailyCap.tiktok, 0);
assert.ok(cs.delayMinSec >= 10 && cs.delayMaxSec >= cs.delayMinSec);
assert.ok(cs.hourTo > cs.hourFrom);
assert.deepEqual(cs.ownHandles, ['gmcstore.id']);
assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);

// ---- API: cari → setujui → follow (driver tiruan, tanpa browser) ----
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'esbv-growth-'));
const fakeBrowser = async () => ({ newPage: async () => ({ close: async () => {} }) });
let followCalls = [];
let behavior = (c) => ({ result: 'followed' });
const driver = {
  async search(page, platform, q) {
    if (platform === 'x') throw new Error('x: belum login di jendela browser bridge');
    return [
      { platform, handle: 'pdl.tactical', url: `https://u/${platform}/pdl.tactical`, name: 'Toko PDL Tactical', snippet: 'celana tactical PDL', followers: 1000 },
      { platform, handle: 'resep.enak', url: `https://u/${platform}/resep.enak`, name: 'Resep Enak', snippet: 'masak kue', followers: 5 },
      { platform, handle: 'gmcstore.id', url: `https://u/${platform}/gmcstore.id`, name: 'GMC', snippet: 'akun sendiri', followers: 9 },
    ];
  },
  async follow(page, platform, c, o) { followCalls.push(`${platform}:${c.handle}:${o.dryRun ? 'dry' : 'real'}`); const r = behavior(c); return o.dryRun && r.result === 'followed' ? { result: 'dry_ok' } : r; },
};
let fakeNow = new Date(2026, 11, 12, 10, 0, 0).getTime(); // jam 10:00 — di dalam jam aktif
const api = createGrowthApi({ ensureBrowser: fakeBrowser, runChat: async () => '["seragam pdl","kaos tactical"]', root: tmp, driver, sleep: async () => {}, now: () => fakeNow });
const server = createServer(async (req, res) => { const u = new URL(req.url, 'http://x'); if (await api(req, res, u)) return; res.writeHead(404).end(); });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const post = async (p, body, headers = {}) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body || {}) }); return { status: r.status, j: await r.json() }; };
const get = async (p) => (await fetch(base + p)).json();
const until = async (fn) => { for (let i = 0; i < 200; i++) { const s = await get('/growth/state'); if (fn(s)) return s; await new Promise((r) => setTimeout(r, 10)); } throw new Error('timeout menunggu job'); };

try {
  // origin asing ditolak
  assert.equal((await post('/growth/settings', {}, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await post('/growth/settings', { ownHandles: ['gmcstore.id'], dailyCap: { instagram: 2, tiktok: 3 } })).status, 200);

  let r = await post('/growth/search', { niche: 'celana tactical', keywords: 'pakaian PDL', platforms: ['instagram', 'tiktok', 'x'], queriesPerPlatform: 2 });
  assert.equal(r.status, 202);
  let s = await until((x) => x.search && !x.search.running);
  assert.equal(s.search.error, null);
  assert.ok(s.search.log.some((l) => /belum login/.test(l)), 'kegagalan login X harus tercatat, bukan menggagalkan semua');
  let list = (await get('/growth/candidates')).candidates;
  assert.equal(list.length, 4, 'pdl.tactical & resep.enak × instagram/tiktok; akun sendiri dikecualikan');
  assert.ok(!list.some((c) => c.handle === 'gmcstore.id'));
  assert.ok(list[0].handle === 'pdl.tactical' && list[0].score > list[3].score);

  // follow tanpa persetujuan ditolak
  assert.equal((await post('/growth/follow/start', { platforms: ['instagram'] })).status, 400);

  // setujui otomatis skor tinggi
  r = await post('/growth/candidates/status', { status: 'approved', minScore: 30 });
  assert.equal(r.j.changed, 2, 'hanya 2 akun mirip yang disetujui');

  // uji coba: tidak mengklik, tidak menambah hitungan harian
  r = await post('/growth/follow/start', { platforms: ['instagram', 'tiktok'], dryRun: true });
  assert.equal(r.status, 202);
  s = await until((x) => x.follow && !x.follow.running);
  assert.equal(s.follow.summary.dryOk, 2);
  assert.equal(s.today.instagram.done, 0);
  assert.ok(followCalls.every((c) => c.endsWith(':dry')));

  // follow sungguhan: dibatasi cap harian (instagram 2, tiktok 3) — sisakan 1 akun per platform
  followCalls = [];
  await post('/growth/candidates/status', { ids: Object.keys(Object.fromEntries((await get('/growth/candidates?status=new')).candidates.map((c) => [c.id, 1]))), status: 'approved' });
  r = await post('/growth/follow/start', { platforms: ['instagram'], limit: 50 });
  s = await until((x) => x.follow && !x.follow.running);
  assert.equal(s.follow.summary.followed, 2);
  assert.equal(s.today.instagram.done, 2);
  assert.ok(s.follow.log.some((l) => /batas harian 2 tercapai|Tidak ada lagi kandidat/.test(l)));

  // di luar jam aktif → tidak berjalan
  fakeNow = new Date(2026, 11, 12, 3, 0, 0).getTime();
  r = await post('/growth/follow/start', { platforms: ['tiktok'], limit: 5 });
  s = await until((x) => x.follow && !x.follow.running);
  assert.ok(s.follow.log.some((l) => /di luar jam aktif/i.test(l)));
  assert.equal(s.today.tiktok.done, 0);

  // terdeteksi captcha → platform dijeda 24 jam & berhenti
  fakeNow = new Date(2026, 11, 12, 11, 0, 0).getTime();
  behavior = () => ({ result: 'blocked' });
  r = await post('/growth/follow/start', { platforms: ['tiktok'], limit: 5 });
  s = await until((x) => x.follow && !x.follow.running);
  assert.deepEqual(s.follow.summary.blocked, ['tiktok']);
  assert.ok(s.blocked.tiktok > fakeNow);
  behavior = () => ({ result: 'followed' });
  await post('/growth/follow/start', { platforms: ['tiktok'], limit: 5 });
  s = await until((x) => x.follow && !x.follow.running);
  assert.equal(s.follow.summary.followed, 0, 'masih dijeda, tidak boleh follow');

  // gagal beruntun menghentikan platform
  await post('/growth/candidates/clear', {});
  await post('/growth/candidates/add', { platform: 'instagram', handle: '@a.one' });
  await post('/growth/candidates/add', { platform: 'instagram', handle: 'b.two' });
  await post('/growth/candidates/add', { platform: 'instagram', handle: 'c.three' });
  await post('/growth/candidates/add', { platform: 'instagram', handle: 'd.four' });
  await post('/growth/candidates/status', { ids: ['instagram:a.one', 'instagram:b.two', 'instagram:c.three', 'instagram:d.four'], status: 'approved' });
  await post('/growth/settings', { maxFailStreak: 3 });
  behavior = () => ({ result: 'no_button', note: 'x' });
  fakeNow = new Date(2026, 11, 13, 11, 0, 0).getTime(); // hari baru
  await post('/growth/follow/start', { platforms: ['instagram'], limit: 10 });
  s = await until((x) => x.follow && !x.follow.running);
  assert.equal(s.follow.summary.failed, 3, 'berhenti setelah 3 gagal beruntun, akun ke-4 tidak disentuh');

  // CSV aman dari formula injection
  await post('/growth/candidates/add', { platform: 'instagram', handle: 'ok.user', name: '=cmd|calc' });
  const csv = await (await fetch(base + '/growth/export.csv')).text();
  assert.ok(csv.includes(`"'=cmd|calc"`));


  // data bertahan setelah restart
  const api2 = createGrowthApi({ ensureBrowser: fakeBrowser, root: tmp, driver, sleep: async () => {}, now: () => fakeNow });
  assert.ok(JSON.parse(fs.readFileSync(path.join(tmp, 'state.json'), 'utf8')).candidates['instagram:ok.user']);
  assert.equal(typeof api2, 'function');
  // ---- TOMBOL FOLLOW LANGSUNG ----
  await post('/growth/candidates/clear', {});
  await post('/growth/settings', { dailyCap: { instagram: 3 }, delayMinSec: 30, maxFailStreak: 3 });
  behavior = () => ({ result: 'followed' });
  followCalls = [];
  fakeNow = new Date(2026, 11, 14, 10, 0, 0).getTime();
  assert.equal((await post('/growth/follow/now', { platform: 'instagram' })).status, 400, 'handle/url wajib');
  assert.equal((await post('/growth/follow/now', { platform: 'myspace', handle: 'x' })).status, 400);
  assert.equal((await post('/growth/follow/now', { platform: 'instagram', handle: 'gmcstore.id' })).j.result, 'skipped_own');
  r = await post('/growth/follow/now', { platform: 'instagram', handle: '@efast_buildingsystem', dryRun: true });
  assert.equal(r.j.result, 'dry_ok'); assert.equal(r.j.today.done, 0);
  r = await post('/growth/follow/now', { platform: 'instagram', handle: '@Efast_BuildingSystem' });
  assert.equal(r.j.result, 'followed'); assert.equal(r.j.today.done, 1);
  assert.equal((await get('/growth/candidates?status=followed')).total, 1, 'otomatis tercatat sebagai kandidat followed');
  r = await post('/growth/follow/now', { platform: 'instagram', handle: 'akun.dua' });
  assert.equal(r.j.result, 'too_soon'); assert.ok(r.j.retryAfterSec > 0);
  fakeNow += 31000;
  r = await post('/growth/follow/now', { platform: 'instagram', url: 'https://www.instagram.com/akun.dua/?hl=id' });
  assert.equal(r.j.result, 'followed');
  fakeNow += 31000;
  assert.equal((await post('/growth/follow/now', { platform: 'instagram', handle: 'akun.tiga' })).j.result, 'followed');
  fakeNow += 31000;
  assert.equal((await post('/growth/follow/now', { platform: 'instagram', handle: 'akun.empat' })).j.result, 'daily_cap');
  assert.equal((await post('/growth/follow/now', { platform: 'instagram', handle: 'akun.empat', force: true })).j.result, 'followed', 'force melewati batas harian biasa');
  fakeNow = new Date(2026, 11, 14, 3, 0, 0).getTime();
  assert.equal((await post('/growth/follow/now', { platform: 'tiktok', handle: 'toko.a' })).j.result, 'outside_hours');
  fakeNow = new Date(2026, 11, 15, 10, 0, 0).getTime();
  behavior = () => ({ result: 'blocked' });
  assert.equal((await post('/growth/follow/now', { platform: 'tiktok', handle: 'toko.a' })).j.result, 'blocked');
  behavior = () => ({ result: 'followed' });
  assert.equal((await post('/growth/follow/now', { platform: 'tiktok', handle: 'toko.b' })).j.result, 'paused', 'platform dijeda 24 jam setelah terdeteksi dibatasi');

  // banyak akun sekaligus: langsung disetujui + hanya akun itu yang diproses
  await post('/growth/candidates/add', { platform: 'x', handle: 'tidak.ikut' });
  await post('/growth/candidates/status', { ids: ['x:tidak.ikut'], status: 'approved' });
  followCalls = [];
  fakeNow = new Date(2026, 11, 17, 10, 0, 0).getTime();
  assert.equal((await post('/growth/follow/accounts', { accounts: [] })).status, 400);
  r = await post('/growth/follow/accounts', { accounts: [{ platform: 'youtube', handle: '@kanal.satu' }, { platform: 'youtube', url: 'https://www.youtube.com/@kanal.dua' }, { platform: 'x', handle: 'bukan valid!!' }] });
  assert.equal(r.status, 202); assert.equal(r.j.queued, 2); assert.equal(r.j.rejected, 1);
  s = await until((x) => x.follow && !x.follow.running);
  assert.equal(s.follow.summary.followed, 2);
  assert.ok(followCalls.every((c) => c.startsWith('youtube:')), 'akun x yang disetujui lebih dulu tidak boleh ikut: ' + followCalls);
  console.log('follow langsung OK: tombol, jeda minimum, cap harian, force, jam aktif, dijeda setelah captcha, banyak akun');

  console.log('growth OK: parser, skor, cap harian, jam aktif, captcha→jeda, gagal beruntun, origin, CSV, persist');
} finally { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
