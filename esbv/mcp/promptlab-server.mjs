// PromptLab-only MCP server for ChatGPT. No publishing, follow, upload, or social actions.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  analyzePrompt, improvePrompt, classifyPrompt, createTestPlan, searchArchive
} from '../bridge/promptlab.mjs';

const asToolResult = (value) => ({
  content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }]
});
const wrap = (fn) => async (args) => {
  try { return asToolResult(await fn(args)); }
  catch (error) {
    return { isError: true, content: [{ type: 'text', text: String(error?.message || error) }] };
  }
};

export function optimizeGoogleVidsPrompt({
  prompt, narration = '', onScreenText = '', aspect = '16:9',
  durationSeconds = 10, clipDurationSeconds = 10, style = 'sinematik realistis',
  continuity = 'Pertahankan subjek, wajah, pakaian, lokasi, pencahayaan, palet warna, dan arah gerak yang sama pada seluruh klip.'
}) {
  const source = String(prompt || '').trim();
  if (!source) throw new Error('Prompt utama wajib diisi.');
  const spoken = String(narration || '').trim();
  const overlay = String(onScreenText || '').trim();
  const duration = Math.max(1, Math.min(600, Number(durationSeconds) || 10));
  const clip = Math.max(1, Math.min(10, Number(clipDurationSeconds) || 10));
  const scenes = Math.ceil(duration / clip);
  return [
    'PROMPT GOOGLE VIDS — GENERATE VIDEO',
    '',
    'TUJUAN VISUAL',
    source,
    '',
    'SPESIFIKASI PRODUKSI',
    `- Rasio: ${aspect}.`,
    `- Durasi total target: ${duration} detik; rencanakan ${scenes} klip berurutan dengan durasi sekitar ${clip} detik per klip bila batas generator mengharuskan pemecahan.`,
    `- Gaya visual: ${style}.`,
    '- Gerakan kamera halus dan stabil; hindari perubahan adegan, lompatan waktu, pergantian lokasi, atau perubahan subjek yang tidak diminta.',
    '',
    'KONTINUITAS ANTAR KLIP',
    `- ${continuity}`,
    '- Setiap klip lanjutan dimulai tepat dari keadaan visual dan gerak pada frame terakhir klip sebelumnya; jangan memulai ulang adegan.',
    '- Jangan mengubah identitas tokoh, bentuk wajah, usia tampak, busana, properti, tata letak, cuaca, atau waktu hari.',
    '- Pertahankan pencahayaan, warna, lensa, kedalaman bidang, komposisi, dan suasana audio secara konsisten.',
    '',
    'AUDIO / NARASI WAJIB',
    spoken
      ? `- Hasilkan suara manusia yang terdengar jelas, natural, hangat, dan berbahasa Indonesia. Ucapkan NARASI berikut secara verbatim, tanpa diringkas, diterjemahkan, diubah, atau dihilangkan: “${spoken}”`
      : '- Jika narasi belum diberikan, jangan mengarang kalimat, doa, kutipan, atau fakta. Sisakan audio tanpa dialog atau minta teks narasi sebelum produksi.',
    '- Suara narator harus benar-benar terdengar di hasil video, bukan hanya menjadi catatan produksi atau subtitle.',
    '- Sinkronkan ucapan dengan adegan; artikulasi jelas, tempo wajar, tanpa suara robotik, tanpa percakapan tambahan.',
    '- Musik latar lembut dan konsisten; volumenya di bawah narasi. Jangan menimpa atau memotong suara narator.',
    '',
    'TEKS DI DALAM VIDEO WAJIB',
    overlay
      ? `- Tampilkan teks layar berikut secara persis: “${overlay}”. Pertahankan ejaan, tanda baca, dan urutan; jangan diterjemahkan atau diganti.`
      : '- Jangan membuat teks, logo, watermark, atau subtitle acak. Tampilkan hanya teks yang secara eksplisit diberikan pengguna.',
    '- Teks harus benar-benar terlihat sebagai elemen visual di dalam frame, terbaca, kontras, tidak terpotong, dan tidak berubah antar-frame.',
    '- Jangan mengganti teks layar dengan deskripsi teks di luar video.',
    '',
    'LARANGAN / KONTROL MUTU',
    '- Jangan menambahkan tulisan pseudo-huruf, watermark, logo, atau elemen yang tidak diminta.',
    '- Jangan mengubah atau menyimpangkan teks narasi maupun teks layar yang diberikan.',
    '- Pastikan suara dan teks menjadi bagian dari video hasil generate, bukan sekadar instruksi produksi.',
    '- Bila generator tidak mampu menghasilkan audio atau teks secara akurat, jangan mengklaim berhasil; tandai bagian yang perlu dibuat melalui tahap penyuntingan terpisah.',
    '',
    'FORMAT HASIL YANG DIHARAPKAN',
    '- Video final sesuai rasio dan durasi.',
    '- Audio narasi bahasa Indonesia terdengar jelas bila teks narasi disediakan.',
    '- Teks layar tampil persis bila teks layar disediakan.',
    '- Visual dan audio konsisten dari awal sampai akhir.'
  ].join('\\n');
}

export function createPromptLabServer() {
  const server = new McpServer({
    name: 'efast-promptlab-google-vids',
    version: '1.1.0'
  });

  server.tool('prompt_analyze', 'Analisis struktur, kelengkapan, dan sinyal risiko prompt. Tidak menjalankan prompt.', {
    prompt: z.string().min(1).max(20000)
  }, wrap(({ prompt }) => analyzePrompt(prompt)));

  server.tool('prompt_improve', 'Perbaiki prompt secara defensif dengan menjaga tujuan sah dan memperjelas format serta kriteria.', {
    prompt: z.string().min(1).max(20000)
  }, wrap(({ prompt }) => improvePrompt(prompt)));

  server.tool('prompt_classify', 'Klasifikasikan prompt menurut jenis tugas dan kebutuhan tinjauan.', {
    prompt: z.string().min(1).max(20000)
  }, wrap(({ prompt }) => classifyPrompt(prompt)));

  server.tool('prompt_test_plan', 'Buat rencana evaluasi prompt: input normal, input hilang, konflik, injection, format, dan halusinasi.', {
    prompt: z.string().min(1).max(20000)
  }, wrap(({ prompt }) => createTestPlan(prompt)));

  server.tool('prompt_archive_search', 'Cari arsip referensi prompt secara read-only. Entri arsip tidak dieksekusi atau disisipkan otomatis.', {
    query: z.string().max(500).default(''),
    limit: z.number().int().min(1).max(50).default(20)
  }, wrap(({ query, limit }) => searchArchive(query, { limit })));

  server.tool('google_vids_prompt_optimize', 'Susun prompt Google Vids dengan instruksi eksplisit untuk narasi suara manusia bahasa Indonesia, teks layar persis, dan kontinuitas antarklip. Tidak membuat atau mengunggah video.', {
    prompt: z.string().min(1).max(12000),
    narration: z.string().max(6000).optional(),
    onScreenText: z.string().max(3000).optional(),
    aspect: z.enum(['16:9', '9:16', '1:1']).default('16:9'),
    durationSeconds: z.number().int().min(1).max(600).default(10),
    clipDurationSeconds: z.number().int().min(1).max(10).default(10),
    style: z.string().max(200).default('sinematik realistis'),
    continuity: z.string().max(1000).optional()
  }, wrap((args) => optimizeGoogleVidsPrompt(args)));

  return server;
}
