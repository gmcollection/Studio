// Tes pool akun AI penulis prompt (v4.6.1): satu akun terpilih; tidak ada rotasi untuk melewati kuota.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalizeAccounts, loadAccounts, createChatAccountPool, classify, AllAccountsRestingError, COOLDOWN_QUOTA_MS } from '../chat-akun.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'akun-'));

// ---- 1. konfigurasi: validasi, normalisasi, label aman untuk nama folder
{
  const a = normalizeAccounts({ gemini: ['A@Gmail.com', 'a@gmail.com', 'bukan-email', 'b@gmail.com'], chatgpt: ['utama', '../../etc', 'Cad-1', 'cad 2', 'cad_3'], claude: [] });
  assert.deepEqual(a.gemini, [{ id: 'a@gmail.com', authuser: 'a@gmail.com' }, { id: 'b@gmail.com', authuser: 'b@gmail.com' }], 'email dinormalkan, duplikat & isian tidak valid dibuang');
  assert.deepEqual(a.chatgpt, [{ id: 'utama', profile: null }, { id: 'cad-1', profile: 'cad-1' }, { id: 'cad_3', profile: 'cad_3' }], 'akun pertama = profil utama; label berbahaya ("../..", spasi) ditolak');
  assert.deepEqual(a.claude, [{ id: 'bawaan', profile: null }], 'kosong = satu akun bawaan (perilaku lama)');
  assert.deepEqual(loadAccounts(path.join(tmp, 'tidak-ada.json')).gemini, [{ id: 'bawaan', profile: null }]);
  fs.writeFileSync(path.join(tmp, 'rusak.json'), '{ rusak'); assert.equal(loadAccounts(path.join(tmp, 'rusak.json')).chatgpt[0].id, 'bawaan');
  const real = loadAccounts(new URL('../akun-ai.json', import.meta.url).pathname);
  assert.equal(real.gemini.length, 6, 'berkas bawaan paket memuat 6 Gmail pemilik');
  console.log('✓ 1. konfigurasi akun: validasi email/label, duplikat, berkas rusak/kosong');
}

// ---- 2. klasifikasi galat
{
  for (const m of ['quota: gemini menolak mengirim', "You've reached your usage limit", 'Anda telah mencapai batas penggunaan', 'too many requests']) assert.equal(classify(m), 'quota', m);
  for (const m of ['gemini: belum login — login di jendela', 'login: akun x belum masuk']) assert.equal(classify(m), 'login', m);
  for (const m of ['Jawaban tidak terbaca dari gemini (selector perlu disesuaikan)', 'gemini: pesan tidak terkirim (tombol kirim tidak ditemukan)', 'Timeout 45000ms exceeded', 'kotak input tidak muncul']) assert.equal(classify(m), 'other', m);
  console.log('✓ 2. klasifikasi: kuota / belum login / galat lain (selector tidak dikira kuota)');
}

// ---- 3. kuota akun terpilih habis -> provider tidak merotasi ke akun kedua
{
  const pool = createChatAccountPool({ accounts: normalizeAccounts({ gemini: ['a@gmail.com', 'b@gmail.com', 'c@gmail.com'] }), stateFile: path.join(tmp, 's3.json') });
  const used = [];
  await assert.rejects(pool.run('gemini', async acct => { used.push(acct.id); throw new Error('quota: gemini menolak mengirim'); }), e => e instanceof AllAccountsRestingError && e.allResting && /kuota habis; menunggu reset resmi/.test(e.message));
  assert.deepEqual(used, ['a@gmail.com'], 'hanya akun terpilih pertama yang dicoba');
  assert.equal(pool.anyAvailable('gemini'), false, 'akun kedua/ketiga tidak dipakai otomatis');
  assert.equal(pool.status().gemini[1].selected, false);
  console.log('✓ 3. kuota habis → tidak ada rotasi akun; pekerjaan beralih provider atau menunggu reset');
}

// ---- 4. akun terpilih dibatasi -> provider lain tetap dapat dipakai, akun lain tidak dirotasi otomatis
{
  const pool = createChatAccountPool({ accounts: normalizeAccounts({ chatgpt: ['utama', 'cad-1'], gemini: ['a@gmail.com'] }) });
  let n = 0;
  await assert.rejects(pool.run('chatgpt', async () => { n++; throw new Error("You've reached your usage limit"); }), AllAccountsRestingError);
  assert.equal(n, 1, 'hanya akun terpilih yang dicoba'); assert.equal(pool.anyAvailable('chatgpt'), false);
  assert.ok(pool.anyAvailable('gemini'), 'AI/provider lain tidak terpengaruh');
  console.log('✓ 4. akun terpilih dibatasi → provider lain tetap tersedia, akun cadangan tidak dipakai untuk kuota');
}

// ---- 5. galat bukan-akun (selector) tidak membuat akun istirahat dan dilempar apa adanya
{
  const pool = createChatAccountPool({ accounts: normalizeAccounts({ gemini: ['a@gmail.com', 'b@gmail.com'] }) });
  let n = 0;
  await assert.rejects(pool.run('gemini', async () => { n++; throw new Error('Jawaban tidak terbaca dari gemini'); }), e => !e.allResting && /tidak terbaca/.test(e.message));
  assert.equal(n, 1); assert.equal(pool.available('gemini').length, 1);
  console.log('✓ 5. galat selector bukan masalah akun: tidak ada akun diistirahatkan, tidak berputar antar akun');
}

// ---- 6. riwayat login bertahan lintas restart; verifikasi berhasil dicatat; tanpa password
{
  let t = 9_000_000; const now = () => t; const file = path.join(tmp, 's6.json');
  const accounts = normalizeAccounts({ gemini: ['a@gmail.com', 'b@gmail.com'] });
  const pool = createChatAccountPool({ accounts, stateFile: file, now });
  pool.mark('gemini', 'a@gmail.com', 'login', 'gemini: belum login');
  const again = createChatAccountPool({ accounts, stateFile: file, now });
  assert.equal(again.available('gemini').length, 0, 'status login tidak hilang saat bridge dimulai ulang');
  assert.equal(again.status().gemini[0].kind, 'login');
  assert.equal(again.status().gemini[0].lastLoginRequiredAt, t);
  assert.ok(!JSON.stringify(fs.readFileSync(file, 'utf8')).match(/password|kata sandi|cookie/i), 'tidak ada kredensial/cookie di berkas status');
  again.clear('gemini', 'a@gmail.com', true);
  assert.equal(again.available('gemini').length, 1, 'setelah pengguna login dan memverifikasi ulang, provider aktif');
  assert.equal(again.status().gemini[0].kind, 'ok');
  assert.equal(again.status().gemini[0].lastVerifiedAt, t);
  const after = createChatAccountPool({ accounts, stateFile: file, now });
  assert.equal(after.status().gemini[0].lastVerifiedAt, t, 'riwayat verifikasi bertahan setelah restart');
  console.log('✓ 6. status login dan riwayat verifikasi bertahan lintas restart; tanpa menyimpan rahasia');
}
console.log('SEMUA TES AKUN AI LULUS');
