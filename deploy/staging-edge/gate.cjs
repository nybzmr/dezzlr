'use strict';
const http = require('node:http');
const fs = require('node:fs');
const {randomBytes, timingSafeEqual, createHash, createHmac} = require('node:crypto');
const expected = Buffer.from(fs.readFileSync('/gate/verifier','utf8').trim(),'hex');
const hookKey = fs.readFileSync('/gate/hook');
if (expected.length !== 32 || hookKey.length < 32) throw Error('invalid configuration');
const hosts = new Set(['staging','staging-merchant','staging-admin','staging-api'].map(h=>h+'.dezzlr.com'));
const callback = '/api/v1/payments/webhooks/razorpay';
const cookie = '__Host-dz4';
const until = Date.parse(process.env.STAGING_EXPIRES_AT);
if (!Number.isFinite(until) || until <= Date.now()) throw Error('missing or expired staging deadline');
const sessions = new Map();
// Caddy forward_auth sends the original request in X-Forwarded-Uri.
// Keep signed URLs out of the form. Independent tabs get separate, short-lived handles.
const pending = new Map();
const checkout = /^\/api\/v1\/checkout\/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\?t=[a-zA-Z0-9_-]{1,512}\.[a-zA-Z0-9_-]{43}$/;
function rememberCheckout(req,host) {
 const path=req.headers['x-forwarded-uri'];
 if(host!=='staging-api.dezzlr.com'||req.headers['x-forwarded-method']!=='GET'||!checkout.test(path))return '';
 const now=Date.now();
 for(const [id,p] of pending)if(p.end<=now)pending.delete(id);
 if(pending.size>=256)pending.delete(pending.keys().next().value);
 const id=randomBytes(24).toString('hex');
 pending.set(id,{path,end:Math.min(until,now+600000)});
 return id;
}
const html = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Dezzlr staging</title><style>body{margin:12vh auto;padding:24px;max-width:360px;font:17px system-ui;background:#fbfaf6;color:#172920}h1{font-size:26px}input,button{display:block;margin:12px 0;width:100%;padding:14px;box-sizing:border-box;font:inherit;border:1px solid #87978f;border-radius:8px}button{background:#14583f;color:white;cursor:pointer}</style><main><h1>Dezzlr · Private staging</h1><form action="/__access" method="post"><label>Staging access code<input type="password" name="code" required maxlength="100" autocomplete="off"></label><button>Continue</button></form><small>Test data only. Sign in to the app separately.</small></main></html>';
function read(req,limit){
 return new Promise((ok,fail)=>{
  let size=0, parts=[];
  req.on('data',chunk=>{size+=chunk.length;if(size>limit)fail(Error('size'));else parts.push(chunk)});
  req.on('error',fail);req.on('end',()=>ok(Buffer.concat(parts)));
 });
}
function reject(res,submitted=false,resume=''){
 // no-referrer makes browsers send Origin: null for a native form POST.
 res.writeHead(401,{'Content-Type':'text/html; charset=utf-8','X-Dezzlr-Gate':'required','Referrer-Policy':'same-origin'});
 const page=pending.has(resume)?html.replace('<label>', '<input type="hidden" name="resume" value="'+resume+'"><label>'):html;
 res.end(submitted ? page.replace('<form ', '<p role="alert">Access denied. Check the code and try again.</p><form ') : page);
}
const server=http.createServer({maxHeaderSize:16384,requestTimeout:12000,headersTimeout:8000},async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');
 res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
 res.setHeader('Referrer-Policy','no-referrer');
 const host=req.headers['x-gate-host'];
 if (!hosts.has(host)||Date.now()>=until){res.writeHead(403);return res.end()}
 try {
  if(req.method==='POST' && req.url===callback && host==='staging-api.dezzlr.com'){
   const sig=req.headers['x-razorpay-signature']||'';
   const body=await read(req,262144);
   const hash=createHmac('sha256',hookKey).update(body).digest();
   if(!/^[a-f0-9]{64}$/.test(sig)||!timingSafeEqual(hash,Buffer.from(sig,'hex'))){
    res.writeHead(401,{'Content-Type':'application/json'});return res.end('{"error":"INVALID_WEBHOOK_SIGNATURE"}')
   }
   const headers={'Content-Type':'application/json','Content-Length':body.length,'x-razorpay-signature':sig,Host:host,'X-Forwarded-Proto':'https'};
   const id=req.headers['x-razorpay-event-id'];
   if(id)headers['x-razorpay-event-id']=id;
   const up=http.request({hostname:'api',port:3001,path:callback,method:'POST',headers,timeout:10000},r=>{
    r.resume();res.writeHead(r.statusCode);res.end()
   });up.on('timeout',()=>up.destroy());up.on('error',()=>{res.writeHead(502);res.end()});up.end(body);return;
  }
  if(req.method==='POST' && req.url==='/__access'){
   const origin=req.headers.origin, site=req.headers['sec-fetch-site'];
   if((origin!==undefined&&origin!=='https://'+host)||
      (site!==undefined&&(site!=='same-origin'||!origin))||
      !/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.headers['content-type']||''))return reject(res,true);
   const form=new URLSearchParams((await read(req,512)).toString());
   const code=form.get('code')||'';
   const api=host==='staging-api.dezzlr.com';
   const resume=api?form.get('resume'):null;
   if(!timingSafeEqual(createHash('sha256').update(code).digest(),expected))return reject(res,true,resume);
   const now=Date.now();
   for(const [id,s] of sessions) if(s.end<=now)sessions.delete(id);
   if(sessions.size>=256)sessions.delete(sessions.keys().next().value);
   const id=randomBytes(32).toString('hex'),ttl=Math.min(28800,Math.floor((until-now)/1000));
   sessions.set(id,{host,end:now+ttl*1000});
   res.setHeader('Set-Cookie',cookie+'='+id+'; Max-Age='+ttl+'; Path=/; Secure; HttpOnly; SameSite=Strict');
   const target=pending.get(resume);
   pending.delete(resume);
   if(api && (!target || target.end<=now) && (resume || req.headers['sec-fetch-mode']==='navigate')){
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
    return res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Dezzlr staging</title><main style="margin:12vh auto;max-width:360px;padding:24px;font:17px system-ui;color:#0B5D3B"><h1>Staging unlocked</h1><p>Return to Dezzlr and check Orders. If your hold is still active and unpaid, tap Pay Now on the same order.</p></main>');
   }
   res.writeHead(303,{Location:target?.path || (api?'/health':'/')});
   return res.end();
  }
  if(req.method==='GET' && req.url==='/verify'){
   const id=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(cookie+'='))?.slice(cookie.length+1);
   const session=sessions.get(id);
   if(session && session.host===host && Date.now()<session.end){res.writeHead(204);return res.end()}
   return reject(res,false,rememberCheckout(req,host));
  }
  reject(res)
 }catch{res.writeHead(400);res.end()}
});
server.listen(8080,'0.0.0.0');
