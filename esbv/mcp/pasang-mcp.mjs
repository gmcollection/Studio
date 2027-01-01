// Memasang server MCP ESBV ke Claude Desktop: menambahkan blok "esbv" ke claude_desktop_config.json
// tanpa mengubah isi lain, dan membuat cadangan (.bak) lebih dulu. Aman dijalankan berulang kali.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverPath = path.join(here, 'server.mjs');
const APPDATA = process.env.APPDATA || '';
const LOCAL = process.env.LOCALAPPDATA || '';

function walk(dir, depth, out) {
  if (depth < 0 || !fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isFile() && e.name === 'claude_desktop_config.json') out.push(p);
    else if (e.isDirectory()) { try { walk(p, depth - 1, out); } catch {} }
  }
}
const found = new Set();
if (APPDATA) { const p = path.join(APPDATA, 'Claude', 'claude_desktop_config.json'); if (fs.existsSync(p)) found.add(p); }
if (LOCAL) {
  const a = []; walk(path.join(LOCAL, 'Claude-Data'), 3, a); a.forEach((p) => found.add(p));
  const pk = path.join(LOCAL, 'Packages');
  if (fs.existsSync(pk)) for (const d of fs.readdirSync(pk)) {
    if (/^Claude_/i.test(d)) { const b = []; walk(path.join(pk, d, 'LocalCache'), 4, b); b.forEach((p) => found.add(p)); }
  }
}
let targets = [...found];
if (!targets.length) {
  if (!APPDATA) { console.error('Folder konfigurasi Claude tidak ditemukan dan APPDATA kosong.'); process.exit(1); }
  const p = path.join(APPDATA, 'Claude', 'claude_desktop_config.json');
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, '{}');
  targets = [p];
  console.log('Belum ada file konfigurasi; dibuat baru:', p);
}

const entry = {
  command: 'node',
  args: [serverPath],
  env: { ESBV_BRIDGE_URL: 'http://127.0.0.1:3921', ESBV_ALLOW_PUBLISH: '0', ESBV_ALLOW_FOLLOW: '1' },
};

let failed = 0;
for (const f of targets) {
  try {
    const raw = fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '');
    let cfg;
    try { cfg = raw.trim() ? JSON.parse(raw) : {}; }
    catch (e) { console.error(`LEWATI ${f}\n  File bukan JSON yang valid (${e.message}). Tidak diubah.`); failed++; continue; }
    fs.copyFileSync(f, f + '.bak');
    cfg.mcpServers = cfg.mcpServers && typeof cfg.mcpServers === 'object' ? cfg.mcpServers : {};
    // pertahankan pengaturan env lama (mis. ESBV_ALLOW_PUBLISH) jika blok esbv sudah ada
    const old = cfg.mcpServers.esbv;
    cfg.mcpServers.esbv = { ...entry, env: { ...entry.env, ...(old && old.env ? old.env : {}) } };
    fs.writeFileSync(f, JSON.stringify(cfg, null, 2));
    console.log('OK  ' + f + '\n    cadangan: ' + f + '.bak');
  } catch (e) { console.error(`GAGAL ${f}: ${e.message}`); failed++; }
}
console.log('\nServer MCP: ' + serverPath);
console.log(failed ? '\nAda file yang gagal diubah (lihat di atas).' : '\nSelesai. TUTUP Claude Desktop sepenuhnya (tray → Quit), lalu buka lagi.');
process.exit(failed ? 1 : 0);
