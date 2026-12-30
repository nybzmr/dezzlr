import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function savedId(input) {
  const summaries = input.trim().split('\n').map(line => JSON.parse(line))
    .filter(record => record.message_type === 'summary');
  const id = summaries[0]?.snapshot_id;
  if (summaries.length !== 1 || typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id))
    throw Error('Expected one complete backup snapshot ID');
  return id;
}

export function snapshotIds(snapshots, host, now = Date.now()) {
  const latest = (tag, age) => {
    const snapshot = snapshots.filter(s => s.hostname === host && s.tags?.includes(tag))
      .sort((a,b) => Date.parse(b.time) - Date.parse(a.time))[0];
    const delta = now - Date.parse(snapshot?.time);
    if (!(delta >= 0 && delta <= age*60000) || !/^[a-f0-9]{64}$/.test(snapshot.id)) {
      throw Error('Missing or stale '+tag+' archive');
    }
    return snapshot;
  };
  const full = latest('full',90);
  const logs = latest('binlog',10);
  if (Date.parse(logs.time) < Date.parse(full.time)) throw Error('Full backup lacks subsequent archive');
  return [full.id,logs.id];
}

// Each archive includes up to sixteen overlapping closed logs. Fail closed if
// the latest archive alone cannot bridge the full dump, even on heavy rotation.
export function verifyChain(source, server, files, now) {
  const first = Number(source.match(/SOURCE_LOG_FILE='binlog\.(\d+)', SOURCE_LOG_POS=\d+/)?.[1]);
  const [uuid, rotation, last] = server.split('\t');
  if (now !== undefined) {
    const age = now - Date.parse(rotation + 'Z');
    if (!(age >= 0 && age < 600000)) throw Error('Stale recovery point');
  }
  if (!/^[0-9a-f-]{36}$/.test(uuid) || !source.includes('\n'+uuid+'\t')) throw Error('Archive server mismatch');
  const numbers = files.map(p => Number(p.match(/^\/snapshot\/binlog\.(\d+)$/)?.[1]))
    .filter(n => n >= first).sort((a,b)=>a-b);
  if (now !== undefined && (!/^binlog\.\d+$/.test(last) || Number(last.slice(7)) !== numbers.at(-1)))
    throw Error('Archive tail missing');
  if (!numbers.length || numbers.some((n,i)=>n!==first+i)) throw Error('Incomplete recovery chain');
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const input = readFileSync(0,'utf8');
  if (process.argv[2] === 'saved') {
    console.log(savedId(input));
  } else if (process.argv[2] === 'ids') {
    console.log(snapshotIds(JSON.parse(input),process.env.COMPOSE_PROJECT_NAME).join(' '));
  } else {
    verifyChain(process.argv[2],process.argv[3],input.trim().split('\n').map(line=>JSON.parse(line).path ?? ''),Date.now());
  }
}
