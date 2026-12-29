import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { spawnSync } from 'node:child_process';
import { manifest, validate, sha, compatible, environment } from '../deploy/release.mjs';
import { checkHistory } from '../deploy/schema.mjs';
import { business, sample } from '../deploy/metrics.mjs';
import { savedId, snapshotIds, verifyChain } from '../deploy/verify-chain.mjs';

const digest = '@sha256:' + 'a'.repeat(64);
const registry = '000000000000.dkr.ecr.ap-south-1.amazonaws.com/';
const images = { REVISION: 'b'.repeat(40), API_IMAGE: registry+'dezzlr-api'+digest,
  WEB_IMAGE: registry+'dezzlr-web'+digest, MYSQL_IMAGE: 'mysql'+digest, RESTIC_IMAGE: 'restic/restic'+digest };

test('only the reviewed release, registry and digests can be promoted', () => {
  const text = manifest(images);
  const release = validate(text,sha(text));
  assert.equal(release.API_IMAGE, images.API_IMAGE);
  assert.throws(() => validate(text,'0'.repeat(64)));
  const injected = text+'COMPOSE_FILE=another.yml\n';
  assert.throws(() => validate(injected,sha(injected)));
  for (const key of ['API_IMAGE','WEB_IMAGE','MYSQL_IMAGE','RESTIC_IMAGE'])
    assert.throws(() => manifest({...images,[key]:'repo:latest'}));
  assert.throws(() => manifest({...images,WEB_IMAGE:images.WEB_IMAGE.replace('000000000000','111111111111')}));
  compatible(release,{...release,REVISION:'d'.repeat(40)});
  assert.throws(() => compatible(release,{...release,SCHEMA_SHA:'x'}));
  assert.throws(() => compatible(release,{...release,MYSQL_IMAGE:'y'}));
});

test('real Compose rendering rejects crossed domains, databases, providers and mutable images', () => {
  for (const stage of ['production','staging']) {
    const env = parseEnv(readFileSync('deploy/'+stage+'.env.example','utf8'));
    for (const key of Object.keys(env)) if (!env[key]) env[key] = sha(key);
    if (stage === 'staging') env.STAGING_TESTER_IP = '11.22.33.44'; // Syntax only, never contacted.
    env.RAZORPAY_KEY_ID = stage==='production' ? 'rzp_live_' + 'x' : 'rzp_test_' + 'x';
    const result = spawnSync('docker',['compose','--env-file','/dev/null','-p','dezzlr-'+stage,
      '-f','docker-compose.yml','config','--format','json'],
    {env:{PATH:process.env.PATH, HOME:process.env.HOME, ...env, ...images},encoding:'utf8'});
    assert.equal(result.status,0);
    const { services } = JSON.parse(result.stdout);
    environment(services,stage,images);
    for (const [service,key,value] of [
      ['api','NODE_ENV','development'], ['api','PAYMENT_PROVIDER','simulated_razorpay'],
      ['api','EMAIL_PROVIDER','auto'], ['mysql','MYSQL_DATABASE','wrong'],
      ...(stage === 'staging' ? [
        ['api','SMS_PROVIDER','msg91'], ['api','SMS_PROVIDER','console'],
        ['api','SMS_ALERT_WEBHOOK_URL','https://example.invalid'], ['api','PUSH_DELIVERY_ENABLED','true'],
        ['api','RAZORPAY_KEY_ID','rzp_test_'],
        ...['','0.0.0.0/0','192.0.2.1','10.1.2.3','100.64.0.1','127.0.0.1','11.22.33.44 0.0.0.0/0']
          .map(ip => ['web','STAGING_TESTER_IP',ip]),
      ] : [['api','SMS_PROVIDER','disabled']]),
      ...['SMS_AUTH_KEY','SMS_TEMPLATE_ID','SMS_SENDER_ID'].map(k => ['api',k,stage==='staging'?'unexpected':'']),
      ['api','DB_NAME','wrong'], ['api','RAZORPAY_KEY_ID',stage==='production'?'rzp_test_x':'rzp_live_x'],
      ['web','API_DOMAIN','example.invalid'], ['api','CORS_ORIGINS','*'],
      ['api','RUN_MIGRATIONS_ON_START','true'], ['api','DB_PASSWORD',env.MIGRATION_PASSWORD],
    ]) {
      const changed = structuredClone(services);
      changed[service].environment[key] = value;
      assert.throws(() => environment(changed,stage,images));
    }
    services.web.image = 'local:latest';
    assert.throws(() => environment(services,stage,images));
  }
});

test('unexpected migration history stops the release', () => {
  checkHistory('001.sql\n002.sql',['001.sql','002.sql']);
  assert.throws(() => checkHistory('001.sql',['001.sql','002.sql']));
  assert.throws(() => checkHistory('001.sql\n002.sql',['001.sql']));
});

test('backup pointers require one complete summary and correctly ordered snapshots', () => {
  const id = 'a'.repeat(64);
  const summary = JSON.stringify({message_type:'summary',snapshot_id:id});
  assert.equal(savedId('{"message_type":"status"}\n'+summary+'\n'),id);
  for (const input of ['', '{}', summary+'\n'+summary, summary.replace(id,'latest'),
    summary.replace(id,id.slice(0,8)), summary.replace('summary','status')])
    assert.throws(() => savedId(input));
  const now = Date.now();
  const full = {hostname:'staging',tags:['full'],id,time:new Date(now).toISOString()};
  const logs = {...full,tags:['binlog'],id:'b'.repeat(64)};
  assert.throws(() => snapshotIds([full,{...logs,time:new Date(now-60000).toISOString()}],'staging',now));
  assert.throws(() => snapshotIds([{...full,time:new Date(now-91*60000).toISOString()},logs],'staging',now));
});

test('missing tail or old rotation cannot send a healthy recovery heartbeat', () => {
  const time = Date.parse('2026-01-01T00:00:00Z');
  const uuid = 'dca54163-c903-45eb-839b-9b3cda477f18';
  const start = "SOURCE_LOG_FILE='binlog.000001', SOURCE_LOG_POS=4\n"+uuid+'\tUTC';
  const end = uuid+'\t2026-01-01 00:00:00\tbinlog.000002';
  const files = ['/snapshot/binlog.000001','/snapshot/binlog.000002'];
  verifyChain(start,end,files,time+300000);
  assert.throws(() => verifyChain(start,end,files,time+600000));
  assert.throws(() => verifyChain(start,end,files.slice(0,1),time));
});

test('host metrics use available RAM, reserved blocks and aggregate payment failures', () => {
  assert.deepEqual(sample('MemAvailable: 409600 kB\n',{bavail:25,blocks:100}),{AvailableMiB:400,DiskUsed:75});
  assert.throws(() => sample('',{}));
  assert.deepEqual(business({payments:1,refunds:2,webhooks:3,jobs:1}),{PaymentFailures:6,MonitorFailed:1});
  assert.equal(business({probeFailed:1}).MonitorFailed,1);
});
