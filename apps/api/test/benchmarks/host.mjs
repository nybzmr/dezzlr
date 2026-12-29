import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';

// Keep Docker access and Chrome on the host. The load container can only
// request a page measurement or CPU samples for the two fixed containers.
const [pageAddress, ...dockerArgs] = process.argv.slice(2);
const child = spawn('docker', dockerArgs, { stdio: ['pipe', 'pipe', 'inherit'] });
const closed = once(child, 'close');

function cpu() {
  return [process.env.API_ID, process.env.MYSQL_ID].map((id) =>
    Number(
      execFileSync('docker', ['exec', id, 'cat', '/sys/fs/cgroup/cpu.stat'], {
        encoding: 'utf8',
      }).match(/usage_usec (\d+)/)[1],
    ),
  );
}

try {
  for await (const line of createInterface({ input: child.stdout })) {
    if (line === '@cpu') {
      child.stdin.write(JSON.stringify(cpu()) + '\n');
    } else if (line === '@page') {
      const { measurePage } = await import('./page.mjs');
      await measurePage('http://' + pageAddress);
      child.stdin.write('true\n');
    } else {
      console.log(line);
    }
  }
  const [code] = await closed;
  process.exitCode = code ?? 1;
} finally {
  child.stdin.end();
}
