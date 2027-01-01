import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createRepurposeApi } from '../repurpose.mjs';
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'esbv-rp-'));const source=path.join(tmp,'sample.mp4');
await new Promise((resolve,reject)=>{const p=spawn('ffmpeg',['-y','-f','lavfi','-i','testsrc2=size=640x360:rate=24','-f','lavfi','-i','sine=frequency=440:sample_rate=44100','-t','12','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac',source]);p.on('error',reject);p.on('close',c=>c===0?resolve():reject(Error('ffmpeg fixture failed')))});
const api=createRepurposeApi();const server=createServer(async(req,res)=>{const u=new URL(req.url,'http://localhost');if(await api(req,res,u))return;res.writeHead(404).end()});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}`;
try{const fd=new FormData();fd.append('file',new Blob([fs.readFileSync(source)],{type:'video/mp4'}),'sample.mp4');let r=await fetch(base+'/repurpose/upload',{method:'POST',body:fd});let j=await r.json();assert.equal(r.status,200);assert.equal(j.ok,true);assert.ok(j.job.duration>11);r=await fetch(base+'/repurpose/render',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:j.job.id,count:2,clipSec:8,aspect:'9:16'})});j=await r.json();assert.equal(r.status,200,JSON.stringify(j));assert.equal(j.job.clips.length,2);r=await fetch(base+j.job.clips[0].url);assert.equal(r.status,200);assert.ok(Number(r.headers.get('content-length'))>20000);console.log('repurpose pipeline OK: upload → ffmpeg render → downloadable MP4');}finally{server.close();fs.rmSync(tmp,{recursive:true,force:true})}
