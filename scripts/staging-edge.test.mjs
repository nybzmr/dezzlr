// Run explicitly with Node and cached caddy:2-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0 and node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400 images.
// No public ports, host credentials, real DNS, public CA or external network.
import { createHash, randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { request } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseEnv } from 'node:util';

function isolated() {
  const dir = mkdtempSync(join(tmpdir(), 'dezzlr-edge-'));
  const run = ['run','--pull=never','--rm','--network=none','--read-only','--tmpfs=/tmp'];
  try {
    const binary = execFileSync('docker', [...run,'--entrypoint=cat','caddy:2-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0','/usr/bin/caddy'],
      { maxBuffer: 128 * 1024 * 1024 });
    writeFileSync(join(dir,'caddy'),binary,{mode:0o755});
    copyFileSync(new URL(import.meta.url),join(dir,'test.mjs'));
    for (const file of ['Caddyfile','staging.env.example','production.env.example'])
      copyFileSync('deploy/'+file,join(dir,file));
    copyFileSync('deploy/staging-edge/Caddyfile',join(dir,'Edgefile'));
    copyFileSync('deploy/staging-edge/gate.cjs',join(dir,'gate.cjs'));
    execFileSync('docker',[...run,'-v',dir+':/edge:ro','-w','/edge','node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400',
      'node','test.mjs','--inside'],{stdio:'inherit',timeout:60000});
  } finally {
    rmSync(dir,{recursive:true,force:true});
  }
}

const probe = '/api/v1/config/public';
const hook = '/api/v1/payments/webhooks/razorpay';
const payload = '{ "synthetic": true }';
const tester = '127.0.0.2';

async function verifyGate() {
  const code = randomBytes(32).toString('hex');
  writeFileSync('/tmp/verifier',createHash('sha256').update(code).digest('hex'));
  writeFileSync('/tmp/hook',randomBytes(32));
  writeFileSync('/tmp/gate.cjs',readFileSync('gate.cjs','utf8').replaceAll('/gate/','/tmp/'));
  writeFileSync('/tmp/Caddyfile',readFileSync('Edgefile','utf8')
    .replace('admin off','local_certs\n skip_install_trust\n admin off')
    .replaceAll('dz4-gate:8080','127.0.0.1:8080').replaceAll('api:3001','127.0.0.1:3001'));
  const gate = spawn(process.execPath,['/tmp/gate.cjs'],{
    env:{STAGING_EXPIRES_AT:new Date(Date.now()+60000).toISOString()},stdio:'inherit',
  });
  const edge = spawn('./caddy',['run','--config','/tmp/Caddyfile'],{
    env:{HOME:'/tmp',XDG_DATA_HOME:'/tmp/data',XDG_CONFIG_HOME:'/tmp/config'},stdio:'ignore',
  });
  const host = 'staging.dezzlr.com';
  const path = probe+'?q=bread&limit=5';
  async function call(servername, route, cookie, origin, extra='', pass=code) {
    const req = request({hostname:'127.0.0.1',servername,agent:false,
      ca:readFileSync('/tmp/data/caddy/pki/authorities/local/root.crt'),
      path:route,method:origin?'POST':'GET',headers:{Host:servername,
        ...(cookie?{Cookie:cookie}:{}),...(origin?{Origin:origin,'Content-Type':'application/x-www-form-urlencoded'}:{})}});
    const response = once(req,'response');
    req.end(origin?'code='+pass+extra:undefined);
    const [res]=await response;
    let body='';
    for await (const chunk of res) body+=chunk;
    return {status:res.statusCode,headers:res.headers,body};
  }
  try {
    let first;
    for(let n=0;n<50;n++){
      try { first=await call(host,path); if(first.status===401) break; } catch { /* starting */ }
      await delay(100);
    }
    assert.equal(first?.status,401);
    assert.equal(first.headers['strict-transport-security'],'max-age=86400');
    assert.equal(first.headers['referrer-policy'],'same-origin');
    assert.equal((await call(host,'/__access',null,'null')).status,401);
    const login=await call(host,'/__access',null,'https://'+host);
    assert.equal(login.status,303);
    const cookie=login.headers['set-cookie'][0].split(';')[0];
    const filtered=await call(host,path,cookie);
    assert.equal(filtered.status,200);
    assert.equal(filtered.body,path);
    assert.equal((await call('staging-admin.dezzlr.com',path,cookie)).status,401);
    const api='staging-api.dezzlr.com';
    const origin='https://'+api;
    const target='/api/v1/checkout/11111111-1111-4111-8111-111111111111?t=test.'+'a'.repeat(43);
    const challenge=await call(api,target);
    assert.equal(challenge.status,401);
    assert.ok(!challenge.body.includes(target));
    const handle=challenge.body.match(/name="resume" value="([a-f0-9]{48})"/)?.[1];
    assert.ok(handle,'checkout context missing');
    const field='&resume='+handle;
    const wrong=await call(api,'/__access',null,origin,field,'wrong');
    assert.equal(wrong.status,401);
    assert.ok(wrong.body.includes(handle));
    const unlocked=await call(api,'/__access',null,origin,field);
    assert.equal(unlocked.status,303);
    assert.equal(unlocked.headers.location,target);
    assert.equal((await call(api,target,unlocked.headers['set-cookie'][0].split(';')[0])).body,target);
    assert.equal((await call(api,'/__access',null,origin,field)).headers.location,undefined);
    assert.equal((await call(api,'/__access',null,origin)).headers.location,'/health');
    for(const url of [target+'&next=https://example.invalid','//example.invalid',probe]){
      assert.ok(!(await call(api,url)).body.includes('name="resume"'));
    }
    console.log('Hosted checkout resume, retry, replay, native login and destination restrictions passed');
    console.log('Browser gate policy, authenticated query and host isolation passed');
  } finally {
    gate.kill();
    edge.kill();
  }
}

async function verify(stage, allow) {
  const template = parseEnv(readFileSync(stage+'.env.example','utf8'));
  const domains = Object.fromEntries(Object.entries(template).filter(([k]) => k.endsWith('_DOMAIN')));
  const config = '{\n local_certs\n skip_install_trust\n admin off\n}\n' +
    readFileSync('Caddyfile','utf8').replaceAll('api:3001','127.0.0.1:3001').replaceAll('/srv/','/tmp/srv/');
  writeFileSync('/tmp/Caddyfile',config);
  const proc = spawn('./caddy',['run','--config','/tmp/Caddyfile'],{
    env:{...domains,HOME:'/tmp',XDG_DATA_HOME:'/tmp/data',XDG_CONFIG_HOME:'/tmp/config',
      ...(allow ? { STAGING_TESTER_IP:tester } : {})},
    stdio:['ignore','ignore','pipe'],
  });
  let errors = '';
  proc.stderr.on('data',chunk => { errors += chunk; });
  const exited = once(proc,'exit');
  let count = 0;
  async function check(host,path,expected,method='GET',peer='127.0.0.1') {
    const ca = readFileSync('/tmp/data/caddy/pki/authorities/local/root.crt');
    const req = request({hostname:'127.0.0.1',localAddress:peer,servername:host,ca,agent:false,
      path,method,timeout:2500,headers:{Host:host,'X-Forwarded-For':tester,'X-Real-IP':tester,
        'X-Razorpay-Signature':'synthetic'}});
    req.on('timeout',()=>req.destroy(new Error('TLS timeout')));
    const response = once(req,'response');
    req.end(method==='POST' ? payload : undefined);
    const [res] = await response;
    let body = '';
    for await (const chunk of res) body += chunk;
    assert.equal(res.statusCode,expected,stage+' '+method+' '+host+path+' from '+peer+' got '+res.statusCode);
    if (expected===200) {
      if (path.startsWith('/api/')) assert.equal(body,path);
      else {
        assert.equal(res.headers['strict-transport-security'],'max-age=31536000');
        assert.match(body,/portal/);
        assert.match(res.headers['content-security-policy'],/frame-ancestors 'none'/);
      }
    }
    count++;
  }
  try {
    for (const host of Object.values(domains)) {
      for (let attempt=0; ; attempt++) {
        try { await check(host,probe,200); break; }
        catch (err) {
          if (proc.exitCode!==null || attempt>=50 || err.code==='ERR_ASSERTION') throw err;
          await delay(100);
        }
      }
      const api = host===domains.API_DOMAIN;
      if (stage==='staging') {
        for (const path of ['/','/assets/food-demo.svg','/api/v1/admin/settings','/metrics','/ready',
          '/api/v1/auth/login',probe+'?q=1',probe+'/',hook]) await check(host,path,403);
        await check(host,probe,403,'POST');
        await check(host,hook,api?204:403,'POST');
        await check(host,hook+'/',403,'POST');
        await check(host,'/api/v1/auth/login',403,'POST');
      }
      const peer = stage==='staging' ? tester : '127.0.0.1';
      const blocked = stage==='staging' && !allow;
      await check(host,'/',blocked?403:api?404:200,'GET',peer);
      await check(host,'/api/v1/admin/settings',blocked?403:200,'GET',peer);
    }
    console.log(stage,allow?'with tester':'without tester',count,'HTTPS checks passed');
  } catch (err) {
    if (proc.exitCode!==null) console.error(errors.slice(-1000));
    throw err;
  } finally {
    proc.kill();
    await exited;
  }
}

if (process.argv.includes('--inside')) {
  for (const portal of ['customer','merchant','admin']) {
    mkdirSync('/tmp/srv/'+portal,{recursive:true});
    writeFileSync('/tmp/srv/'+portal+'/index.html','portal '+portal);
  }
  const backend = createServer(async (req,res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    if (req.url===hook && req.method==='POST' && body===payload &&
        req.headers['x-razorpay-signature']==='synthetic') res.statusCode=204;
    res.end(req.url);
  });
  backend.listen(3001,'127.0.0.1');
  await once(backend,'listening');
  try {
    await verify('staging',true);
    await verify('staging',false);
    await verify('production',false);
    await verifyGate();
  } finally {
    backend.close();
  }
} else isolated();
