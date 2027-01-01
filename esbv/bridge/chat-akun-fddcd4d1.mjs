/**
 * Pool akun untuk AI penulis prompt (Gemini / ChatGPT / Claude / Grok) — v4.6.1.
 *
 * Aturan keamanan: satu akun yang dipilih/terdaftar pertama digunakan per provider.
 * Kuota habis tidak memicu rotasi akun; sistem beralih ke provider berbeda yang diizinkan
 * atau memarkir pekerjaan sampai kuota akun terpilih pulih secara resmi.
 *  - Kata sandi tidak pernah disimpan atau diketik otomatis. Tiap akun login SEKALI, manual:
 *      gemini  : akun Google di profil browser utama (dipilih lewat ?authuser=<email>)
 *      lainnya : satu akun = satu profil browser sendiri (bridge/.profile-akun/<label>); akun pertama memakai profil utama.
 *
 * Modul ini murni logika (tanpa browser) supaya bisa diuji; server.mjs yang memanggil browser.
 */
import fs from 'node:fs';

export const COOLDOWN_QUOTA_MS = Number.MAX_SAFE_INTEGER; // kompatibilitas: kuota tidak diberi perkiraan waktu reset
export const COOLDOWN_LOGIN_MS = 30 * 60 * 1000;    // belum login / sesi habis (diperiksa lagi setelah bridge dijalankan ulang)
const TARGETS = ['gemini', 'chatgpt', 'claude', 'grok'];
const EMAIL = /^[^\s@/\\]+@[^\s@/\\]+\.[^\s@/\\]+$/;
const LABEL = /^[a-z0-9][a-z0-9_-]{0,29}$/;          // dipakai sebagai nama folder profil: hanya karakter aman

/** Baca akun-ai.json -> { gemini:[{id,authuser}], chatgpt:[{id,profile}], ... }. Kosong/rusak = satu akun bawaan (perilaku lama). */
export function normalizeAccounts(cfg = {}) {
  const out = {};
  for (const t of TARGETS) {
    const raw = Array.isArray(cfg?.[t]) ? cfg[t] : [];
    const list = []; const seen = new Set();
    for (const x of raw) {
      const s = String(x ?? '').trim().toLowerCase();
      if (!s || seen.has(s)) continue;
      if (t === 'gemini') { if (!EMAIL.test(s)) continue; list.push({ id: s, authuser: s }); }
      else { if (!LABEL.test(s)) continue; list.push({ id: s, profile: list.length ? s : null }); }   // akun pertama = profil utama
      seen.add(s);
    }
    out[t] = list.length ? list.slice(0, 12) : [{ id: 'bawaan', profile: null }];
  }
  return out;
}

export function loadAccounts(file) {
  try { return normalizeAccounts(JSON.parse(fs.readFileSync(file, 'utf8'))); } catch { return normalizeAccounts({}); }
}

export const classify = msg => {
  const m = String(msg || '');
  if (/^quota|batas pemakaian|mencapai batas|usage limit|reached (?:your|the|our).{0,40}limit|limit.{0,30}(?:reached|exceeded)|(?:hit|reached).{0,30}limit|too many requests/i.test(m)) return 'quota';
  if (/belum login|belum masuk|^login|sign.?in required|log.?in required/i.test(m)) return 'login';
  return 'other';
};

export class AllAccountsRestingError extends Error {
  constructor(target, detail) { super(`${target}: semua akun sedang kuota habis / belum login (${detail})`); this.allResting = true; this.target = target; }
}

export function createChatAccountPool({ accounts, stateFile = '', now = Date.now, cooldownQuota = COOLDOWN_QUOTA_MS, cooldownLogin = COOLDOWN_LOGIN_MS } = {}) {
  accounts = accounts || normalizeAccounts({});
  let state = {};
  try { if (stateFile) state = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch { /* baru */ }
  // Riwayat status sesi dipertahankan lintas restart. Status login hanya dibersihkan
  // setelah pengguna menyelesaikan login manual dan menekan Coba lagi.
  const key = (t, id) => `${t}|${id}`;
  const save = () => { if (stateFile) try { const tmp = `${stateFile}.${process.pid}.tmp`; fs.writeFileSync(tmp, JSON.stringify(state, null, 2)); fs.renameSync(tmp, stateFile); } catch { /* tidak fatal */ } };
  const resting = (t, id) => {
    const rec = state[key(t, id)];
    return rec?.kind === 'quota' || rec?.kind === 'login' || (rec?.until || 0) > now();
  };
  const selected = t => list(t).slice(0, 1);
  const list = t => accounts[t] || [];

  const api = {
    accounts: list,
    available: t => selected(t).filter(a => !resting(t, a.id)),
    anyAvailable: t => api.available(t).length > 0,
    status: () => Object.fromEntries(TARGETS.map(t => [t, list(t).map((a, i) => {
      const rec = state[key(t, a.id)] || {};
      return { id: a.id, selected: i === 0, available: i === 0 && !resting(t, a.id),
        kind: rec.kind || '', why: rec.why || (i === 0 ? '' : 'tidak dipilih otomatis'),
        until: rec.until || 0, lastVerifiedAt: rec.lastVerifiedAt || 0,
        lastLoginRequiredAt: rec.lastLoginRequiredAt || 0 };
    })])),
    mark(t, id, kind, why) {
      const prev = state[key(t, id)] || {};
      state[key(t, id)] = { ...prev, kind,
        why: String(why || '').split('\\n')[0].slice(0, 160),
        until: null,
        lastLoginRequiredAt: kind === 'login' ? now() : (prev.lastLoginRequiredAt || 0) };
      save();
    },
    clear(t, id, verified = false) {
      const prev = state[key(t, id)] || {};
      if (verified) state[key(t, id)] = { kind: 'ok', why: '', until: null,
        lastVerifiedAt: now(), lastLoginRequiredAt: prev.lastLoginRequiredAt || 0 };
      else if (prev.kind) state[key(t, id)] = { ...prev, kind: '', why: '', until: null };
      else return;
      save();
    },
    /** Jalankan hanya akun terpilih. Kuota/login tidak pernah memicu rotasi akun otomatis. */
    async run(t, fn) {
      const acct = selected(t)[0];
      if (!acct) throw new AllAccountsRestingError(t, 'tidak ada akun terpilih');
      if (resting(t, acct.id)) throw new AllAccountsRestingError(t, `${acct.id}: ${state[key(t, acct.id)]?.kind === 'quota' ? 'kuota menunggu reset resmi' : 'akun sedang istirahat'}`);
      try {
        const result = await fn(acct);
        api.clear(t, acct.id, true);
        return { result, acct };
      } catch (e) {
        const kind = classify(e.message);
        if (kind === 'other') throw e;
        api.mark(t, acct.id, kind, e.message);
        throw new AllAccountsRestingError(t, `${acct.id}: ${kind === 'quota' ? 'kuota habis; menunggu reset resmi' : 'belum login; silakan login manual'}`);
      }
    },
  };
  return api;
}
