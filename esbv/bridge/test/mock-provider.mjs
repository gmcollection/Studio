// Situs generator video TIRUAN untuk menguji adapter tanpa akun/kuota.
// Meniru perilaku nyata: halaman penuh video contoh (galeri) + hasil BARU muncul beberapa detik setelah Generate.
import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { spawnSync } from 'node:child_process';
export const PORT = 4399;
export function startMock() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'esbv-mock-'));
  const mk = (name, color, noise) => {
    const r = spawnSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=s=320x568:d=4:r=24,hue=h=${color}${noise ? ',noise=alls=40:allf=t' : ''}`, '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '600k', path.join(dir, name)], { stdio: ['ignore', 'ignore', 'pipe'], timeout: 60000 });
    if (r.status !== 0) throw new Error('ffmpeg wajib ada untuk tes ini: ' + r.stderr);
  };
  ['show1.webm', 'show2.webm', 'show3.webm'].forEach((n, i) => mk(n, 80 * (i + 1), true));
  mk('gen.webm', 200, true); mk('gen2.webm', 20, true);
  const page = mode => `<!doctype html><html><body>
  <nav><button>Create</button> <a href="#">Explore</a></nav>
  ${[1, 2, 3].map(i => `<div><video src="/show${i}.webm" autoplay loop muted playsinline width=160></video><span>Showcase ${i}</span><a download href="/show${i}.webm">Download</a></div>`).join('')}
  <textarea placeholder="Describe the video you want to generate" rows=4 cols=60></textarea><span>16:9</span> <span>5s</span><button id="go">Generate</button>
  <div id="feed"></div>
  <script>const mode=${JSON.stringify(mode)};
  document.getElementById('go').onclick=()=>{const p=document.querySelector('textarea').value;if(!p)return;
    const feed=document.getElementById('feed');feed.innerHTML='<div>Generating 12%...</div>';
    setTimeout(()=>{const t=(mode==='noecho'||mode==='ambig')?'your video is ready':p.slice(0,200);
      feed.innerHTML='<div class="card"><p>'+t.replace(/</g,'&lt;')+'</p><video src="/gen.webm" autoplay loop muted width=160></video><button aria-label="Download video">Download</button></div>'
      +(mode==='ambig'?'<div class="card"><p>another</p><video src="/gen2.webm" autoplay loop muted width=160></video></div>':'');},9000);};
  </script></body></html>`;
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page(u.searchParams.get('mode') || 'ok')); }
    const f = path.join(dir, path.basename(u.pathname));
    if (fs.existsSync(f)) { res.writeHead(200, { 'content-type': 'video/webm' }); return fs.createReadStream(f).pipe(res); }
    res.writeHead(404); res.end();
  }).listen(PORT);
  return { dir, close: () => srv.close() };
}
