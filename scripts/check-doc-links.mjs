// Run from the repository root. Check the files that will travel with Git.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';

const files = new Set(execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean));
const docs = [...files].filter(file => file.endsWith('.md'));
const contents = new Map();
const read = file => {
  if (!contents.has(file)) contents.set(file, readFileSync(file, 'utf8'));
  return contents.get(file);
};

function validFragment(file, fragment) {
  const text = read(file);
  const range = fragment.match(/^L(\d+)(?:-L(\d+))?$/);
  if (range) {
    const start = Number(range[1]);
    const end = Number(range[2] ?? start);
    return start > 0 && start <= end && end <= text.trimEnd().split('\n').length;
  }
  const ids = new Set();
  for (const [, title] of text.matchAll(/^#{1,6}\s+(.+)$/gm)) {
    const slug = title.trim().toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, '').replaceAll(' ', '-');
    let id = slug;
    for (let i = 1; ids.has(id); i++) id = slug + '-' + i;
    ids.add(id);
  }
  return ids.has(fragment);
}

let count = 0;
for (const file of docs) {
  for (const [, url] of read(file).matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^(https?:|mailto:)/i.test(url)) continue;
    count++;
    const [path, fragment] = url.split('#');
    const target = path ? normalize(join(dirname(file), decodeURIComponent(path))) : file;
    const prefix = target.replace(/\/$/, '') + '/';
    const exists = files.has(target) || (!fragment && [...files].some(name => name.startsWith(prefix)));
    if (!exists || (fragment && !validFragment(target, decodeURIComponent(fragment)))) {
      console.error(file, url);
      process.exitCode = 1;
    }
  }
}
console.log('Checked', count, 'local links in', docs.length, 'Markdown files');
