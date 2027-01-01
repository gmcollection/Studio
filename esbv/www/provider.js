/* EFAST v2 — Provider Router
   Prioritas TANPA API KEY:
   1. Ollama lokal (gratis total)
   2. Bridge mode → buka ChatGPT / Gemini / Claude / Grok (akun gratis user), salin-tempel balik
   3. Opsional: key pool (Gemini/Groq/OpenRouter/...) jika user punya
*/
(() => {
'use strict';
const EF = window.EF;
const { store, uid, toast } = EF;

const KEYS_STORE = 'efast-v2-keys';
const STAT_STORE = 'efast-v2-prov-stat';

/* ---------- Katalog ---------- */
const CATALOG = {
  ollama: {
    label: 'Ollama (lokal, tanpa key)',
    free: true, needsKey: false,
    models: [], defaultModel: '',
    keyHelp: 'Install Ollama → ollama.com. Tanpa API key.',
    maxKeys: 0,
  },
  'bridge-auto': {
    label: 'Bridge otomatis (Playwright lokal)',
    free: true, needsKey: false,
    models: ['gemini', 'chatgpt', 'claude', 'grok'],
    defaultModel: 'gemini',
    keyHelp: 'Jalankan: cd bridge && npm start — fully otomatis, tanpa salin-tempel.',
    maxKeys: 0,
  },
  bridge: {
    label: 'Bridge manual (salin-tempel, cadangan)',
    free: true, needsKey: false,
    models: ['chatgpt', 'gemini', 'claude', 'grok', 'perplexity'],
    defaultModel: 'gemini',
    keyHelp: 'Cadangan jika worker otomatis belum jalan.',
    maxKeys: 0,
  },
  gemini: {
    label: 'Gemini API (opsional)',
    free: true, needsKey: true,
    models: ['gemini-2.0-flash', 'gemini-2.0-flash-lite', 'gemini-1.5-flash'],
    defaultModel: 'gemini-2.0-flash',
    keyHelp: 'https://aistudio.google.com/apikey',
    maxKeys: 8,
  },
  openrouter: {
    label: 'OpenRouter (opsional)',
    free: true, needsKey: true,
    models: ['google/gemma-2-9b-it:free', 'meta-llama/llama-3.2-3b-instruct:free'],
    defaultModel: 'google/gemma-2-9b-it:free',
    keyHelp: 'https://openrouter.ai/keys',
    maxKeys: 6,
  },
  groq: {
    label: 'Groq (opsional)',
    free: true, needsKey: true,
    models: ['llama-3.1-8b-instant', 'gemma2-9b-it'],
    defaultModel: 'llama-3.1-8b-instant',
    keyHelp: 'https://console.groq.com/keys',
    maxKeys: 4,
  },
  deepseek: {
    label: 'DeepSeek (opsional)',
    free: true, needsKey: true,
    models: ['deepseek-chat'],
    defaultModel: 'deepseek-chat',
    keyHelp: 'https://platform.deepseek.com/api_keys',
    maxKeys: 3,
  },
  together: {
    label: 'Together (opsional)',
    free: true, needsKey: true,
    models: ['meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo'],
    defaultModel: 'meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo',
    keyHelp: 'https://api.together.xyz/settings/api-keys',
    maxKeys: 3,
  },
};

/* ---------- Key pool (opsional) ---------- */
function loadKeys() {
  return store.get(KEYS_STORE, { gemini: [], openrouter: [], groq: [], together: [], deepseek: [] });
}
function saveKeys(k) { store.set(KEYS_STORE, k); }
function loadStat() { return store.get(STAT_STORE, {}); }
function saveStat(s) { store.set(STAT_STORE, s); }

function markDead(provider, key, minutes = 25) {
  const s = loadStat();
  s[provider + '::' + key.slice(0, 12)] = Date.now() + minutes * 60 * 1000;
  saveStat(s);
}
function isDead(provider, key) {
  const s = loadStat();
  const t = s[provider + '::' + key.slice(0, 12)];
  return t && t > Date.now();
}
function clearDead(provider, key) {
  const s = loadStat();
  delete s[provider + '::' + key.slice(0, 12)];
  saveStat(s);
}
function nextKey(provider) {
  const keys = (loadKeys()[provider] || []).filter(k => k && !isDead(provider, k));
  if (!keys.length) return null;
  const s = loadStat();
  const last = s['rr_' + provider] || 0;
  s['rr_' + provider] = last + 1;
  saveStat(s);
  return keys[last % keys.length];
}

/* ---------- Ollama ---------- */
async function callOllama({ base, model, messages, signal, temperature = 0.7, maxTokens = 2048, attachments = [] }) {
  if (attachments.length) messages = messages.map(m => m.role === 'user' ? { ...m, images: attachments.map(a => a.data) } : m);
  const r = await fetch((base || 'http://localhost:11434').replace(/\/$/, '') + '/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: model || 'llama3.2',
      messages,
      stream: false,
      options: { temperature, num_predict: maxTokens },
    }),
    signal,
  });
  if (!r.ok) {
    const t = await r.text().catch(() => '');
    throw new Error(`Ollama ${r.status}: ${t.slice(0, 160)}`);
  }
  const j = await r.json();
  return j.message?.content || '';
}

/* ---------- API providers (opsional) ---------- */
async function callGemini({ key, model, messages, signal, temperature = 0.7, maxTokens = 4096, attachments = [] }) {
  const contents = [];
  let system = '';
  for (const m of messages) {
    if (m.role === 'system') { system += (system ? '\n' : '') + m.content; continue; }
    contents.push({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] });
  }
  if (attachments.length && contents[0]) contents[0].parts.push(...attachments.map(a => ({ inlineData: { mimeType: a.mime, data: a.data } })));
  const body = { contents, generationConfig: { temperature, maxOutputTokens: maxTokens } };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  if (r.status === 429 || r.status === 403) {
    markDead('gemini', key, 30);
    throw Object.assign(new Error('Gemini quota'), { code: 'QUOTA', provider: 'gemini', key });
  }
  if (!r.ok) throw new Error(`Gemini ${r.status}: ${(await r.text().catch(() => '')).slice(0, 160)}`);
  const j = await r.json();
  const text = j.candidates?.[0]?.content?.parts?.map(p => p.text).join('') || '';
  if (!text) throw new Error('Gemini kosong');
  clearDead('gemini', key);
  return text;
}

async function callOpenAIStyle({ base, key, model, messages, signal, temperature = 0.7, maxTokens = 4096, provider }) {
  const r = await fetch(base + '/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + key,
      ...(provider === 'openrouter' ? { 'HTTP-Referer': location.origin || 'https://esbv.local', 'X-Title': 'ESBV' } : {}),
    },
    body: JSON.stringify({
      model, messages: messages.map(m => ({ role: m.role, content: m.content })),
      temperature, max_tokens: maxTokens, stream: false,
    }),
    signal,
  });
  if (r.status === 429 || r.status === 402) {
    markDead(provider, key, 20);
    throw Object.assign(new Error(provider + ' quota'), { code: 'QUOTA', provider, key });
  }
  if (!r.ok) throw new Error(`${provider} ${r.status}: ${(await r.text().catch(() => '')).slice(0, 160)}`);
  const j = await r.json();
  const text = j.choices?.[0]?.message?.content || '';
  if (!text) throw new Error(provider + ' kosong');
  clearDead(provider, key);
  return text;
}

/* ---------- Bridge mode (TANPA API KEY) ---------- */
const BRIDGE_TARGETS = {
  chatgpt: {
    label: 'ChatGPT',
    url: 'https://chatgpt.com/',
    note: 'Tempel prompt di kotak chat, kirim, lalu salin jawaban balik ke ESBV.',
  },
  gemini: {
    label: 'Gemini',
    url: 'https://gemini.google.com/app',
    note: 'Tempel prompt, kirim, salin jawaban balik.',
  },
  claude: {
    label: 'Claude',
    url: 'https://claude.ai/new',
    note: 'Tempel prompt, kirim, salin jawaban balik.',
  },
  grok: {
    label: 'Grok',
    url: 'https://x.com/i/grok',
    note: 'Tempel prompt di Grok, kirim, salin jawaban balik.',
  },
  perplexity: {
    label: 'Perplexity',
    url: 'https://www.perplexity.ai/',
    note: 'Tempel prompt, kirim, salin jawaban balik.',
  },
};

/** Build a single prompt string from messages for bridge paste */
function messagesToPrompt(messages) {
  const parts = [];
  for (const m of messages) {
    if (m.role === 'system') parts.push('[SYSTEM]\n' + m.content);
    else if (m.role === 'user') parts.push('[USER]\n' + m.content);
    else if (m.role === 'assistant') parts.push('[ASSISTANT]\n' + m.content);
  }
  parts.push('\n[INSTRUKSI]\nJawab lengkap sesuai permintaan di atas. Bahasa Indonesia kecuali diminta lain. Jangan ringkas berlebihan.');
  return parts.join('\n\n');
}

/**
 * Bridge chat: copy prompt to clipboard, open target AI, wait for user to paste answer back.
 * Returns a Promise that resolves when user submits the answer via UI callback.
 */
function bridgeChat({ messages, target = 'gemini', onBridge, attachments = [] }) {
  const prompt = messagesToPrompt(messages);
  const info = BRIDGE_TARGETS[target] || BRIDGE_TARGETS.gemini;

  return new Promise(async (resolve, reject) => {
    try {
      await navigator.clipboard.writeText(prompt);
    } catch {
      /* clipboard may fail on insecure context — still open the site */
    }

    // Notify UI to show paste-back panel
    if (typeof onBridge === 'function') {
      onBridge({
        target,
        label: info.label,
        url: info.url,
        note: info.note + (attachments.length ? ` PENTING: lampirkan juga file ini di chat tersebut: ${attachments.map(a => a.name).join(', ')}.` : ''),
        prompt,
        submit: (answer) => {
          const t = (answer || '').trim();
          if (!t) { reject(new Error('Jawaban kosong')); return; }
          resolve(t);
        },
        cancel: () => reject(Object.assign(new Error('Bridge dibatalkan'), { name: 'AbortError' })),
      });
    } else {
      // fallback: open and reject with instruction
      window.open(info.url, '_blank', 'noopener');
      reject(new Error('Mode bridge: salin prompt sudah di clipboard. Tempel di ' + info.label + ', lalu kembalikan jawaban lewat UI.'));
    }

    // also open the site
    window.open(info.url, '_blank', 'noopener');
  });
}

/* ---------- Public chat() ---------- */
/** Default order: zero-key first */
const PROVIDER_ORDER = ['ollama', 'bridge-auto', 'bridge', 'gemini', 'groq', 'openrouter', 'deepseek', 'together'];

async function chat({
  messages,
  preferred = null,
  model = null,
  temperature = 0.7,
  maxTokens = 4096,
  signal = null,
  onProvider = null,
  onBridge = null,       // required for bridge mode UI
  allowBridge = true,
  attachments = [],     // foto / PDF: [{ name, kind, mime, data(base64) }]
} = {}) {
  const cfg = EF.cfg || {};
  const order = preferred
    ? [preferred, ...PROVIDER_ORDER.filter(p => p !== preferred)]
    : (cfg.providerOrder || PROVIDER_ORDER).slice();

  // If user forced offline
  if (cfg.provider === 'offline') throw new Error('Mode offline aktif');

  const errors = [];

  for (const prov of order) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

    try {
      // --- Ollama (no key) ---
      if (prov === 'ollama') {
        const base = cfg.ollamaUrl || 'http://localhost:11434';
        let m = model || cfg.model || 'llama3.2';
        // quick ping
        try {
          const ping = await fetch(base.replace(/\/$/, '') + '/api/tags', { signal: AbortSignal.timeout(2500) });
          if (!ping.ok) throw new Error('down');
          if (attachments.length) {
            // hanya model vision yang bisa melihat foto; PDF tidak bisa
            const vision = /llava|vision|moondream|minicpm-v|qwen[\d.]*-?vl|gemma3|llama4/i;
            const names = ((await ping.json()).models || []).map(x => x.name);
            m = attachments.every(a => a.kind === 'image') ? (vision.test(m) && names.includes(m) ? m : names.find(n => vision.test(n))) : null;
            if (!m) { errors.push('ollama: tidak ada model yang bisa membaca lampiran ini'); continue; }
          }
        } catch {
          errors.push('ollama: tidak aktif');
          continue;
        }
        if (onProvider) onProvider('ollama', m);
        return await callOllama({ base, model: m, messages, signal, temperature, maxTokens, attachments });
      }

      // --- Local Automation Bridge (Playwright, fully automatic, no API key) ---
      if (prov === 'bridge' || prov === 'bridge-auto') {
        const base = (cfg.bridgeUrl || 'http://127.0.0.1:3921').replace(/\/$/, '');
        // probe
        let up = false;
        try {
          const h = await fetch(base + '/health', { signal: AbortSignal.timeout(1500) });
          up = h.ok;
          if (up && attachments.length && !(await h.json()).attachments) {
            up = false;
            errors.push('bridge: versi lama masih berjalan, tutup lalu jalankan lagi bridge/START.bat');
            continue;
          }
        } catch { up = false; }
        if (up) {
          const target = model || cfg.bridgeTarget || 'gemini';
          if (onProvider) onProvider('bridge-auto', target);
          const r = await fetch(base + '/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ target, messages, files: attachments.map(a => ({ name: a.name, mime: a.mime, data: a.data })) }),
            signal,
          });
          const j = await r.json().catch(() => ({}));
          if (!r.ok || !j.ok) throw new Error(j.error || ('bridge-auto HTTP ' + r.status));
          if (j.target && j.target !== target && onProvider) onProvider('bridge-auto', j.target + ' (pindah otomatis dari ' + target + ')');
          return j.text;
        }
        // if automation bridge down and prov was bridge-auto only, fall through to manual
        if (prov === 'bridge-auto') {
          errors.push('bridge-auto: worker belum jalan (cd bridge && npm start)');
          continue;
        }
      }

      // --- Bridge manual (fallback salin-tempel) ---
      if (prov === 'bridge') {
        if (!allowBridge) { errors.push('bridge: dimatikan'); continue; }
        const target = model || cfg.bridgeTarget || 'gemini';
        if (onProvider) onProvider('bridge', target);
        return await bridgeChat({ messages, target, onBridge, attachments });
      }

      // --- API providers (optional keys) ---
      if (attachments.length && prov !== 'gemini') continue; // penyedia lain di daftar ini tidak membaca file
      const key = nextKey(prov);
      if (!key) { errors.push(prov + ': tidak ada key'); continue; }
      const cat = CATALOG[prov];
      const m = model || cfg[prov + 'Model'] || cat.defaultModel;
      if (onProvider) onProvider(prov, m);

      if (prov === 'gemini') return await callGemini({ key, model: m, messages, signal, temperature, maxTokens, attachments });
      if (prov === 'openrouter') return await callOpenAIStyle({ base: 'https://openrouter.ai/api/v1', key, model: m, messages, signal, temperature, maxTokens, provider: 'openrouter' });
      if (prov === 'groq') return await callOpenAIStyle({ base: 'https://api.groq.com/openai/v1', key, model: m, messages, signal, temperature, maxTokens, provider: 'groq' });
      if (prov === 'together') return await callOpenAIStyle({ base: 'https://api.together.xyz/v1', key, model: m, messages, signal, temperature, maxTokens, provider: 'together' });
      if (prov === 'deepseek') return await callOpenAIStyle({ base: 'https://api.deepseek.com/v1', key, model: m, messages, signal, temperature, maxTokens, provider: 'deepseek' });
    } catch (e) {
      if (e.code === 'QUOTA') { errors.push(prov + ': quota habis'); continue; }
      if (e.name === 'AbortError') throw e;
      errors.push(prov + ': ' + (e.message || e));
      continue;
    }
  }

  throw new Error(
    'Semua jalur gagal.\n' +
    errors.join('\n') +
    '\n\nTanpa API key: nyalakan Ollama di komputer, atau pakai mode Bridge (buka ChatGPT/Gemini/Claude gratis lalu tempel balik).'
  );
}

/* ---------- Key helpers ---------- */
function addKey(provider, key) {
  key = (key || '').trim();
  if (!key) return false;
  const all = loadKeys();
  if (!all[provider]) all[provider] = [];
  if (all[provider].includes(key)) return true;
  const max = CATALOG[provider]?.maxKeys || 5;
  all[provider].unshift(key);
  if (all[provider].length > max) all[provider] = all[provider].slice(0, max);
  saveKeys(all);
  return true;
}
function removeKey(provider, key) {
  const all = loadKeys();
  all[provider] = (all[provider] || []).filter(k => k !== key);
  saveKeys(all);
}
function listKeys(provider) {
  return (loadKeys()[provider] || []).map(k => ({
    key: k, short: k.slice(0, 8) + '…' + k.slice(-4), dead: isDead(provider, k),
  }));
}
function aliveCount() {
  let n = 0;
  // ollama counts as 1 if we can't ping here; bridge always available
  n += 1; // bridge always
  for (const p of ['gemini', 'groq', 'openrouter', 'deepseek', 'together']) {
    n += (loadKeys()[p] || []).filter(k => !isDead(p, k)).length;
  }
  return n;
}

async function probeOllama() {
  const base = (EF.cfg && EF.cfg.ollamaUrl) || 'http://localhost:11434';
  try {
    const r = await fetch(base.replace(/\/$/, '') + '/api/tags', { signal: AbortSignal.timeout(2500) });
    if (!r.ok) return { ok: false };
    const j = await r.json();
    const models = (j.models || []).map(m => m.name);
    return { ok: true, models };
  } catch {
    return { ok: false, models: [] };
  }
}

EF.Provider = {
  CATALOG,
  PROVIDER_ORDER,
  BRIDGE_TARGETS,
  chat,
  bridgeChat,
  messagesToPrompt,
  addKey,
  removeKey,
  listKeys,
  loadKeys,
  aliveCount,
  nextKey,
  markDead,
  isDead,
  probeOllama,
};
})();
