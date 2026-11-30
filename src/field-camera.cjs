'use strict';
// Calibrate → Field camera, the main process's part. The page's CSP keeps it off other hosts, so a Raspberry Pi camera
// (examples/field-camera-pi) is reached from here: its /status.json, and its /stream.mjpg split into JPEGs, of which only
// the newest is handed to the page, and only once the page has taken the last one (so nothing queues). Also the files a
// team saves: the Pi's server and the tags to print.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');

const DEFAULT_PORT=8090;
// A Pi's address as typed: a hostname or an IPv4 address, an optional port, http only, no path. → {host, port, text}.
function parseAddress(input){
  let s=String(input??'').trim();
  if(!s)throw Error('Type the Raspberry Pi’s address, for example raspberrypi.local or 192.168.1.20.');
  if(s.length>300)throw Error('That address is too long.');
  const scheme=/^([a-z][a-z0-9+.-]*):\/\//i.exec(s);
  if(scheme){if(scheme[1].toLowerCase()!=='http')throw Error('Use the Pi’s plain address. Torque reaches it over http.');s=s.slice(scheme[0].length);}
  s=s.replace(/\/+$/,'');
  if(/[/?#@\\\s]/.test(s))throw Error('Type only the Pi’s address and port, with nothing after them.');
  const m=/^([^:]+)(?::(\d{1,5}))?$/.exec(s);if(!m)throw Error('That is not an address Torque can use.');
  const host=m[1].toLowerCase(),port=m[2]===undefined?DEFAULT_PORT:Number(m[2]);
  if(!(port>=1&&port<=65535))throw Error('The port must be a number from 1 to 65535.');
  const ipv4=/^\d{1,3}(\.\d{1,3}){3}$/.test(host);
  if(ipv4){if(host.split('.').some(p=>Number(p)>255||(p.length>1&&p[0]==='0')))throw Error('That IP address is not valid.');}
  else{const labels=host.split('.');if(host.length>253||/^[\d.]+$/.test(host)||labels.some(l=>!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(l)))throw Error('That is not an address Torque can use.');}
  return {host,port,text:port===DEFAULT_PORT?host:`${host}:${port}`};
}

// Splits a multipart/x-mixed-replace MJPEG stream into JPEGs. Parts with a Content-Length are cut by it; parts without one
// are cut at the JPEG's end marker. Whatever cannot be read is skipped up to the next JPEG start, and the buffer is capped.
class MjpegSplitter{
  constructor(onFrame,{limit=8*1024*1024}={}){this.onFrame=onFrame;this.limit=limit;this.buf=Buffer.alloc(0);}
  push(chunk){
    this.buf=this.buf.length?Buffer.concat([this.buf,chunk]):Buffer.from(chunk);
    for(;;){
      const soi=this.buf.indexOf(SOI);if(soi<0){this.trim();return;}
      // The part's headers, if any, sit just before the JPEG: the last blank line before it.
      const head=this.buf.subarray(0,soi).toString('latin1'),len=/content-length:\s*(\d+)/i.exec(head.slice(head.lastIndexOf('--')>=0?head.lastIndexOf('--'):0));
      let end=-1;
      if(len){const n=Number(len[1]);if(this.buf.length<soi+n)return this.cap();end=soi+n;}
      else{const e=this.buf.indexOf(EOI,soi+2);if(e<0)return this.cap();end=e+2;}
      const jpeg=this.buf.subarray(soi,end);this.buf=this.buf.subarray(end);
      try{this.onFrame(Buffer.from(jpeg));}catch{}
    }
  }
  // Between frames only a part's headers are kept (a few kilobytes at most), so its Content-Length is still there when the JPEG starts.
  trim(){if(this.buf.length>4096)this.buf=this.buf.subarray(this.buf.length-4096);}
  // A frame still arriving: everything is kept (its headers too) unless it has grown past the limit.
  cap(){if(this.buf.length>this.limit)this.buf=Buffer.alloc(0);}
}
const SOI=Buffer.from([0xff,0xd8,0xff]),EOI=Buffer.from([0xff,0xd9]);

// GET a small JSON document with a timeout.
function getJson(host,port,file,timeout=2000){
  return new Promise((resolve,reject)=>{
    const req=http.get({host,port,path:file,timeout,headers:{Accept:'application/json'}},res=>{
      if(res.statusCode!==200){res.resume();return reject(Error(`The Pi answered with error ${res.statusCode}.`));}
      let size=0;const parts=[];res.on('data',c=>{size+=c.length;if(size>65536){req.destroy();reject(Error('The Pi sent too much.'));}else parts.push(c);});
      res.on('end',()=>{try{resolve(JSON.parse(Buffer.concat(parts).toString('utf8')));}catch{reject(Error('That is not a Torque field camera.'));}});});
    req.on('timeout',()=>req.destroy(Object.assign(Error('timeout'),{code:'ETIMEDOUT'})));
    req.on('error',e=>reject(reach(e,host)));
  });
}
const reach=(e,host)=>e.code==='ETIMEDOUT'?Error(`Torque could not reach ${host} within 2 seconds. Check that the Pi is on and on the same network as this computer.`)
  :e.code==='ENOTFOUND'?Error(`Torque could not find ${host} on this network. Check the address.`)
  :e.code==='ECONNREFUSED'?Error(`${host} is there, but nothing answers on that port. Check that the field camera service is running on the Pi.`)
  :e.message?.startsWith('The Pi')||e.message?.startsWith('That is')?e:Error(`Torque could not reach ${host}: ${e.message}`);

async function status(address){
  const a=parseAddress(address),s=await getJson(a.host,a.port,'/status.json');
  if(!s||s.app!=='torque-field-camera')throw Error('Something answers at that address, but it is not a Torque field camera.');
  return {address:a.text,version:String(s.version??''),camera:String(s.camera??''),width:Number(s.width)||0,height:Number(s.height)||0,fps:Number(s.fps)||0,ok:!!s.ok,error:s.error?String(s.error):''};
}

// One Pi stream at a time. send(frame) gives the page a frame; ack() says it took it.
class PiStream{
  constructor(send){this.send=send;this.req=null;this.latest=null;this.waiting=false;this.seq=0;this.epoch=0;}
  start(address){
    const a=parseAddress(address);this.stop();const epoch=++this.epoch;
    return new Promise((resolve,reject)=>{
      const req=this.req=http.get({host:a.host,port:a.port,path:'/stream.mjpg',timeout:5000},res=>{
        if(res.statusCode!==200||!/multipart/i.test(res.headers['content-type']||'')){res.resume();req.destroy();return reject(Error('The Pi did not send a video stream.'));}
        req.setTimeout(10000);const split=new MjpegSplitter(jpeg=>{if(epoch!==this.epoch)return;this.latest={seq:++this.seq,bytes:jpeg};this.pump();});
        res.on('data',c=>{if(epoch===this.epoch)split.push(c);});res.on('end',()=>{if(epoch===this.epoch)this.ended('The Pi stopped sending pictures.');});
        resolve({address:a.text});});
      req.on('timeout',()=>req.destroy(Object.assign(Error('timeout'),{code:'ETIMEDOUT'})));
      req.on('error',e=>{if(epoch!==this.epoch)return;const err=reach(e,a.host);if(this.req===req&&req.res)this.ended(err.message);reject(err);});
    });
  }
  pump(){if(this.waiting||!this.latest)return;const f=this.latest;this.latest=null;this.waiting=true;this.send({seq:f.seq,bytes:f.bytes});}
  ack(){this.waiting=false;this.pump();}
  ended(error){this.req=null;this.latest=null;this.waiting=false;this.send({ended:true,error});}
  stop(){this.epoch++;const r=this.req;this.req=null;this.latest=null;this.waiting=false;try{r?.destroy();}catch{}}
}

// The Pi's server, copied into the folder the team picks (as field-camera-pi/), install.sh still runnable.
function savePiFiles(folder){
  const src=path.join(__dirname,'..','examples','field-camera-pi');if(!fs.existsSync(src))throw Error('The Raspberry Pi files are missing from this copy of Torque.');
  const dest=path.join(folder,'field-camera-pi');fs.cpSync(src,dest,{recursive:true,force:true});
  try{fs.chmodSync(path.join(dest,'install.sh'),0o755);}catch{}
  return dest;
}

// The tags to print, one page each, at their real size: an HTML page for printToPDF. Sizes the page to fit the biggest.
function tagsPage(list){
  const Tags=require('../ui/field-camera-tags.js');
  const items=(Array.isArray(list)?list:[]).slice(0,8).map(t=>({id:Number(t?.id),size:Number(t?.size),name:String(t?.name||'').replace(/[<>&"]/g,'').slice(0,60)}))
    .filter(t=>Tags.CODES[t.id]!==undefined&&t.size>=1&&t.size<=30);
  if(!items.length)throw Error('There are no tags to print.');
  const sheets=items.map(t=>({...t,svg:Tags.printSheet(t.id,t.size)})),dims=s=>{const m=/width="([\d.]+)in" height="([\d.]+)in"/.exec(s.svg);return [Number(m[1]),Number(m[2])];};
  const w=Math.max(...sheets.map(s=>dims(s)[0])),h=Math.max(...sheets.map(s=>dims(s)[1]))+.4;
  const page=w<=8.3&&h<=10.8?{name:'Letter',w:8.5,h:11}:w<=10.8&&h<=16.8?{name:'Tabloid',w:11,h:17}:{name:null,w:Math.ceil(w+.5),h:Math.ceil(h+.5)};
  const html=`<!doctype html><html><head><meta charset="utf-8"><style>@page{size:${page.w}in ${page.h}in;margin:0}html,body{margin:0;background:#fff}
    .p{width:${page.w}in;height:${page.h}in;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.15in;break-after:page;font:10pt Helvetica,Arial,sans-serif;color:#000}.p:last-child{break-after:auto}</style></head><body>${
    sheets.map(s=>`<div class="p">${s.svg}<div>${s.name?`${s.name}. `:''}Print at actual size (100 %), then check that the black square is ${s.size} in across.</div></div>`).join('')}</body></html>`;
  return {html,page};
}

module.exports={DEFAULT_PORT,parseAddress,MjpegSplitter,getJson,status,PiStream,savePiFiles,tagsPage};
