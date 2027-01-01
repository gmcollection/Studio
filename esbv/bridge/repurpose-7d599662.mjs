/** ESBV Repurpose Engine: upload a source video, split it into real MP4 clips, normalize to social formats. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'repurpose-jobs');
fs.mkdirSync(ROOT,{recursive:true});
const jobs = new Map();
// Pulihkan metadata job setelah bridge dimulai ulang.
for (const id of fs.readdirSync(ROOT)) {
 try { const dir=path.join(ROOT,id); const meta=JSON.parse(fs.readFileSync(path.join(dir,'job.json'),'utf8')); const sourceName=fs.readdirSync(dir).find(n=>/^source\.(mp4|mov|m4v|webm|mkv)$/i.test(n)); if(sourceName){jobs.set(id,{...meta,id,dir,source:path.join(dir,sourceName)});} } catch {}
}
const run = (cmd,args,timeout=30*60*1000)=>new Promise((resolve,reject)=>{
 const p=spawn(cmd,args,{windowsHide:true}); let err=''; const timer=setTimeout(()=>{p.kill('SIGKILL');reject(new Error(cmd+' timeout'));},timeout);
 p.stderr.on('data',d=>err+=d); p.on('error',e=>{clearTimeout(timer);reject(new Error(cmd+' tidak ditemukan: '+e.message));});
 p.on('close',c=>{clearTimeout(timer);c===0?resolve():reject(new Error(err.slice(-1200)||cmd+' gagal'))});
});
const json=(res,status,obj)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Access-Control-Allow-Origin':'*'});res.end(JSON.stringify(obj));return true;};
async function body(req,limit=1024*1024){const a=[];let n=0;for await(const c of req){n+=c.length;if(n>limit)throw Error('Request terlalu besar');a.push(c)}return Buffer.concat(a)}
async function probe(file){const {stdout,...rest}=await new Promise((resolve,reject)=>{const p=spawn('ffprobe',['-v','error','-show_entries','format=duration:stream=codec_type,width,height','-of','json',file]);let out='',err='';p.stdout.on('data',d=>out+=d);p.stderr.on('data',d=>err+=d);p.on('error',reject);p.on('close',c=>c?reject(Error(err)):resolve({stdout:out}));});const j=JSON.parse(stdout);const v=j.streams?.find(x=>x.codec_type==='video');if(!v)throw Error('File tidak memiliki stream video');return {duration:Number(j.format?.duration||0),width:v.width,height:v.height};}
function parseMultipart(buf,ct){const m=ct.match(/boundary=(?:"([^"]+)"|([^;]+))/i);if(!m)throw Error('Multipart boundary tidak ditemukan');const boundary=Buffer.from('--'+(m[1]||m[2]));let pos=0;while((pos=buf.indexOf(boundary,pos))>=0){pos+=boundary.length;if(buf[pos]===45)break;if(buf[pos]===13)pos+=2;const end=buf.indexOf(Buffer.from('\r\n\r\n'),pos);if(end<0)break;const head=buf.slice(pos,end).toString();const next=buf.indexOf(boundary,end+4);if(next<0)break;let data=buf.slice(end+4,next-2);const name=(head.match(/name="([^"]+)"/)||[])[1];const filename=(head.match(/filename="([^"]*)"/)||[])[1];if(name==='file'&&filename)return {filename,data};pos=next;}throw Error('Field file tidak ditemukan');}
export function createRepurposeApi(){return async function handle(req,res,url){
 if(url.pathname==='/repurpose/upload'&&req.method==='POST'){
  try{const b=await body(req,1024*1024*1024);const part=parseMultipart(b,req.headers['content-type']||'');const ext=(path.extname(part.filename).toLowerCase()||'.mp4');if(!['.mp4','.mov','.m4v','.webm','.mkv'].includes(ext))throw Error('Format video tidak didukung');const id=crypto.randomUUID();const dir=path.join(ROOT,id);fs.mkdirSync(dir,{recursive:true});const source=path.join(dir,'source'+ext);fs.writeFileSync(source,part.data);const info=await probe(source);const job={id,dir,source,filename:path.basename(part.filename),info,status:'uploaded',clips:[],createdAt:new Date().toISOString()};jobs.set(id,job);fs.writeFileSync(path.join(dir,'job.json'),JSON.stringify({...job,dir:undefined,source:undefined},null,2));return json(res,200,{ok:true,job:{id,filename:job.filename,...info,status:job.status}});}catch(e){return json(res,400,{ok:false,error:e.message})}
 }
 if(url.pathname==='/repurpose/render'&&req.method==='POST'){
  try{const d=JSON.parse((await body(req)).toString()||'{}');const job=jobs.get(d.id);if(!job)throw Error('Job tidak ditemukan. Upload ulang video sumber.');if(job.status==='rendering')throw Error('Render sedang berjalan');const clipSec=Math.max(8,Math.min(180,Number(d.clipSec)||45));const count=Math.max(1,Math.min(20,Math.floor(Number(d.count)||5)));const aspect=d.aspect==='16:9'?'16:9':d.aspect==='1:1'?'1:1':'9:16';const size=aspect==='16:9'?[1920,1080]:aspect==='1:1'?[1080,1080]:[1080,1920];job.status='rendering';job.clips=[];
   const duration=job.info.duration;const usable=Math.min(duration,count*clipSec);const actualCount=Math.min(count,Math.ceil(duration/clipSec));
   for(let i=0;i<actualCount;i++){const start=i*clipSec;const sec=Math.min(clipSec,duration-start);if(sec<2)continue;const out=path.join(job.dir,`clip-${String(i+1).padStart(2,'0')}.mp4`);const [w,h]=size;const vf=`scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},fps=30,setsar=1,format=yuv420p`;await run('ffmpeg',['-y','-ss',String(start),'-i',job.source,'-t',String(sec),'-vf',vf,'-c:v','libx264','-preset','veryfast','-crf','21','-c:a','aac','-b:a','128k','-movflags','+faststart',out]);const pi=await probe(out);job.clips.push({index:i+1,start,duration:pi.duration,file:path.basename(out),url:`/repurpose/${job.id}/clip-${String(i+1).padStart(2,'0')}.mp4`,width:pi.width,height:pi.height,size:fs.statSync(out).size});}
   job.status='ready';job.aspect=aspect;job.updatedAt=new Date().toISOString();fs.writeFileSync(path.join(job.dir,'job.json'),JSON.stringify({...job,dir:undefined,source:undefined},null,2));return json(res,200,{ok:true,job:{id:job.id,status:job.status,clips:job.clips,aspect}});
  }catch(e){return json(res,500,{ok:false,error:e.message})}
 }
 const fileMatch=url.pathname.match(/^\/repurpose\/([a-f0-9-]+)\/(clip-\d+\.mp4)$/i);if(fileMatch&&req.method==='GET'){
  const job=jobs.get(fileMatch[1]);if(!job)return json(res,404,{error:'Job tidak ditemukan'});const file=path.join(job.dir,fileMatch[2]);if(!fs.existsSync(file))return json(res,404,{error:'Klip belum tersedia'});res.writeHead(200,{'Content-Type':'video/mp4','Content-Length':fs.statSync(file).size,'Access-Control-Allow-Origin':'*','Content-Disposition':`inline; filename="${path.basename(file)}"`});fs.createReadStream(file).pipe(res);return true;
 }
 if(url.pathname==='/repurpose/jobs'&&req.method==='GET'){return json(res,200,{ok:true,jobs:[...jobs.values()].map(j=>({id:j.id,filename:j.filename,status:j.status,info:j.info,clips:j.clips}))});}
 return false;
}}
