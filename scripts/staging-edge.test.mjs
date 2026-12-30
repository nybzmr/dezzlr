// Run explicitly with Node and cached caddy:2-alpine and node:22-alpine images.
// No public ports, host credentials, real DNS, public CA or external network.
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
    const binary = execFileSync('docker', [...run,'--entrypoint=cat','caddy:2-alpine','/usr/bin/caddy'],
      { maxBuffer: 128 * 1024 * 1024 });
    writeFileSync(join(dir,'caddy'),binary,{mode:0o755});
    copyFileSync(new URL(import.meta.url),join(dir,'test.mjs'));
    for (const file of ['Caddyfile','staging.env.example','production.env.example'])
      copyFileSync('deploy/'+file,join(dir,file));
    execFileSync('docker',[...run,'-v',dir+':/edge:ro','-w','/edge','node:22-alpine',
      'node','test.mjs','--inside'],{stdio:'inherit',timeout:60000});
  } finally {
    rmSync(dir,{recursive:true,force:true});
  }
}

const probe = '/api/v1/config/public';
const hook = '/api/v1/payments/webhooks/razorpay';
const payload = '{ "synthetic": true }';
const tester = '127.0.0.2';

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
  } finally {
    backend.close();
  }
} else isolated();
