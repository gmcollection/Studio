/* ESBV — continuous episode production pipeline */
(() => {
'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const API = 'http://127.0.0.1:3921';
const PROVIDERS = [
  ['dreamina','Dreamina / CapCut'],['kling','Kling AI'],['hailuo','Hailuo AI'],
  ['pixverse','PixVerse'],['vidu','Vidu'],['runway','Runway'],
  ['leonardo','Leonardo AI'],['firefly','Adobe Firefly'],['vids','Google Vids']
];
let state = { jobId: localStorage.getItem('esbv_episode_job') || '', busy: false, timer: null };
const req = async (path, data) => {
  const r = await fetch(API + path, data ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)} : {});
  const j = path.endsWith('/final') ? null : await r.json().catch(()=>({}));
  if (!r.ok) throw new Error(j?.error || `Bridge HTTP ${r.status}`);
  return j;
};
function render() {
  $('#view').innerHTML = `<div class="pad">
    <div class="eyebrow">ESBV · CONTINUOUS EPISODE ENGINE</div>
    <h1>Produksi episode berkelanjutan</h1>
    <p class="lead">Prompt → klip AI 8/10 detik → failover provider → QC klip → perakitan episode → QC manual → cover dan metadata → upload.</p>
    <div class="note warn"><strong>Catatan provider:</strong> layanan gratis memakai kuota akun, wilayah, antrean, watermark, dan syarat lisensi yang dapat berubah. ESBV memakai sesi browser yang sudah login. Provider yang tidak dapat diakses atau selector-nya berubah akan dilewati; sistem tidak membuat file video palsu.</div>
    <div class="card">
      <h2>1. Rencana episode</h2>
      <label class="f"><span>Judul seri / episode</span><input id="ep-title" maxlength="120" placeholder="Contoh: Arsip Nusantara — Episode 1"></label>
      <label class="f"><span>Ide cerita / isi episode</span><textarea id="ep-topic" rows="4" placeholder="Tuliskan tema, alur, karakter, lokasi, gaya visual, bahasa narasi, dan akhir episode."></textarea></label>
      <div class="grid3">
        <label class="f"><span>Durasi target episode (menit)</span><input id="ep-minutes" type="number" min="1" max="60" value="3"></label>
        <label class="f"><span>Durasi target klip</span><select id="ep-seconds"><option value="8">8 detik</option><option value="10">10 detik</option></select></label>
        <label class="f"><span>Format utama</span><select id="ep-ratio"><option value="9:16">9:16 · Shorts/Reels/TikTok</option><option value="16:9">16:9 · YouTube</option><option value="1:1">1:1 · Feed</option></select></label>
      </div>
      <label class="f"><span>AI untuk menulis prompt (bridge)</span><select id="ep-chat"><option value="gemini">Gemini (fallback ChatGPT/Claude/Grok)</option><option value="chatgpt">ChatGPT (fallback aktif)</option><option value="claude">Claude (fallback aktif)</option><option value="grok">Grok (fallback aktif)</option></select></label>
      <div class="f"><span>Provider video (urut failover)</span>
        <div class="grid3">${PROVIDERS.map(([id,label],i)=>`<label class="row" style="gap:6px"><input type="checkbox" data-provider="${id}" ${i<9?'checked':''}> ${label}</label>`).join('')}</div>
      </div>
      <div class="row"><button class="b p" id="ep-start">✦ Buat prompt & mulai produksi</button><span id="ep-status" class="hint"></span></div>
    </div>
    <div class="card" style="margin-top:12px">
      <h2>2. Status produksi</h2><div id="ep-job" class="hint">Belum ada job aktif. Isi rencana episode di atas.</div>
      <div id="ep-preview"></div>
      <div class="row" id="ep-actions"></div>
      <pre id="ep-log" style="white-space:pre-wrap;max-height:260px;overflow:auto"></pre>
    </div>
  </div>`;
  $('#ep-start').onclick = startEpisode;
  if (state.jobId) refreshJob().catch(e => { $('#ep-job').textContent = e.message; });
}
function parseJson(text) {
  const clean = String(text).replace(/```(?:json)?/gi,'').replace(/```/g,'').trim();
  const m = clean.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('AI tidak mengembalikan JSON scene yang valid.');
  return JSON.parse(m[0]);
}
async function startEpisode() {
  if (state.busy) return;
  const title = $('#ep-title').value.trim(), topic = $('#ep-topic').value.trim();
  const minutes = Math.max(1, Math.min(60, Number($('#ep-minutes').value)||3));
  const sec = Number($('#ep-seconds').value) === 10 ? 10 : 8;
  const providers = [...document.querySelectorAll('[data-provider]:checked')].map(x=>x.dataset.provider);
  if (!topic) return alert('Isi ide cerita episode terlebih dahulu.');
  if (!providers.length) return alert('Pilih minimal satu provider video.');
  state.busy = true; $('#ep-start').disabled = true; $('#ep-status').textContent = 'Menyusun prompt lengkap dan daftar adegan…';
  try {
    const sceneCount = Math.ceil(minutes*60/sec);
    const prompt = `Bertindak sebagai showrunner dan sutradara. Buat rencana produksi episode video berbahasa Indonesia dengan judul "${title || 'Episode ESBV'}". Brief: ${topic}. Target durasi sekitar ${minutes} menit, ${sceneCount} adegan, tiap adegan tepat ditargetkan ${sec} detik. Susun cerita berkesinambungan dari pembuka sampai penutup. Tetapkan character bible, wardrobe, lokasi, palet warna, pencahayaan, gaya kamera, aturan kontinuitas, dan ringkasan episode. Setiap prompt adegan harus mandiri, sangat visual, menyebut aksi, kamera, latar, pencahayaan, mood, dan continuity anchor. Jangan menyertakan teks overlay atau subtitle di footage. Keluarkan HANYA JSON valid: {"title":"...","series_bible":"...","episode_summary":"...","scenes":[{"sec":${sec},"prompt":"..."}]}. Tepat ${sceneCount} adegan.`;
    const chat = await req('/chat',{target:$('#ep-chat').value,prompt,fallback:true});
    const plan = parseJson(chat.text);
    if (!Array.isArray(plan.scenes) || !plan.scenes.length) throw new Error('JSON tidak berisi scenes.');
    // prompt adegan = aksi visual adegan itu + ciri tokoh SINGKAT. Bible/ringkasan episode panjang tidak ditempel
    // ke setiap prompt: kotak prompt generator video terbatas dan teks cerita membuat hasilnya ngawur.
    const anchor = String(plan.series_bible || '').replace(/\s+/g,' ').trim().slice(0,320);
    const scenes = plan.scenes.map(x=>({sec:sec,prompt:`${x.prompt || ''}${anchor ? `\nKONSISTENSI TOKOH: ${anchor}` : ''}`}));
    const started = await req('/video/start',{title:plan.title || title || 'Episode ESBV',aspect:$('#ep-ratio').value,chatTarget:$('#ep-chat').value,providers,maxTries:6,scenes,targetTotal:minutes*60,english:true,reviewScenes:false});
    (started.warnings||[]).forEach(w=>{ $('#ep-status').textContent = 'PERHATIAN: '+w; });
    state.jobId = started.id; localStorage.setItem('esbv_episode_job',state.jobId);
    $('#ep-status').textContent = `Prompt siap · ${scenes.length} adegan · Job ${state.jobId}`;
    await refreshJob(); beginPolling();
  } catch(e) { $('#ep-status').textContent = 'Gagal: '+e.message; }
  finally { state.busy=false; $('#ep-start').disabled=false; }
}
function beginPolling() {
  if (state.timer) clearInterval(state.timer);
  state.timer = setInterval(()=>refreshJob().catch(e=>$('#ep-job').textContent=e.message),5000);
}
async function refreshJob() {
  if (!state.jobId) return;
  const data = await req('/video/'+state.jobId);
  const j = data.job;
  $('#ep-job').innerHTML = `<strong>${esc(j.title)}</strong><br>Status: <b>${esc(j.status)}</b><br>Adegan: ${(j.scenes||[]).filter(x=>x.status==='ok').length}/${(j.scenes||[]).length} selesai`;
  $('#ep-log').textContent = (j.log||[]).slice(-60).join('\n');
  const actions = $('#ep-actions'); actions.innerHTML='';
  const preview = $('#ep-preview'); preview.innerHTML='';
  if (j.status === 'waiting_scene_review') {
    if (window.EF.renderSceneReview) window.EF.renderSceneReview(preview, { API, id: state.jobId, job: j, onChange: beginPolling });
    if (state.timer) { clearInterval(state.timer); state.timer=null; }
  } else if (j.status === 'waiting_qc') {
    preview.innerHTML = `<video controls playsinline style="width:100%;max-height:520px;margin-top:12px" src="${API}/video/${state.jobId}/final"></video><p><a href="${API}/video/${state.jobId}/final" download="episode-${state.jobId}.mp4">Unduh video final untuk pemeriksaan</a></p>`;
    actions.innerHTML = `<button class="b p" id="ep-approve">✓ Setujui QC</button><button class="b d" id="ep-reject">Tolak QC</button>`;
    $('#ep-approve').onclick = ()=>approve(true); $('#ep-reject').onclick=()=>approve(false);
    if (state.timer) { clearInterval(state.timer); state.timer=null; }
  } else if (j.status === 'approved_ready_to_publish') {
    preview.innerHTML = `<p>QC disetujui. Cover dan metadata platform sudah dibuat.</p>${Object.entries(j.covers||{}).map(([p,path])=>`<div><b>${esc(p)}</b><br><img style="max-width:180px" src="${API}/video/${state.jobId}/cover?platform=${p}"></div>`).join('')}`;
    actions.innerHTML = `<button class="b p" id="ep-upload">Upload & publikasikan</button>`;
    $('#ep-upload').onclick=prepareUpload;
    if (state.timer) { clearInterval(state.timer); state.timer=null; }
  } else if (['upload_prepared','publish_command_sent'].includes(j.status)) {
    preview.innerHTML = `<p>Upload: ${esc(j.status)}. Periksa jendela browser setiap platform.</p><pre>${esc(JSON.stringify(j.uploads||{},null,2))}</pre>`;
    if (state.timer) { clearInterval(state.timer); state.timer=null; }
  } else if (['needs_attention','error','rejected_qc'].includes(j.status)) {
    if (j.parked) preview.innerHTML = `<p><strong>⏸ Dihentikan otomatis:</strong> ${esc(j.parked.why)}. Bridge mengerjakan pekerjaan lain (posting/follow) agar tidak menunggu sia-sia. ${j.parked.retryAt ? 'Dicoba lagi otomatis pukul ' + new Date(j.parked.retryAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + '.' : 'Tidak dicoba otomatis lagi — periksa login/kredit provider, lalu coba ulang.'}</p>`;
    actions.innerHTML = `<button class="b p" id="ep-retry">Coba ulang adegan yang gagal</button>`;
    $('#ep-retry').onclick=async()=>{await req('/video/retry',{id:state.jobId});beginPolling();refreshJob();};
    if (state.timer && !(j.parked && j.parked.retryAt)) { clearInterval(state.timer); state.timer=null; }   // diparkir + ada jadwal coba lagi: tetap pantau
  }
}
async function approve(yes) {
  const note = yes ? '' : (prompt('Catatan penolakan QC:') || 'QC ditolak');
  await req('/video/'+state.jobId+'/approve',{approved:yes,note,topic:$('#ep-title').value});
  await refreshJob();
}
async function prepareUpload() {
  const platforms = ['youtube','tiktok','instagram'];
  await req('/video/'+state.jobId+'/publish',{platforms,autoPublish:true});
  await refreshJob();
}
window.EF = window.EF || {};
window.EF.renderEpisode = render;
})();