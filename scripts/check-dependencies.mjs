// Run from the monorepo root, including in a Git archive without .git metadata.
import { isBuiltin } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

const read = path => readFileSync(path, 'utf8');
const manifests = new Map();
const missing = new Set();
let checked = 0;
function check(owner, file, specifier, runtime = false) {
  if (isBuiltin(specifier) || specifier.startsWith('.') || specifier.startsWith('/')) return;
  // Each Vite portal and the Vitest config map this alias into the shared workspace.
  const alias = specifier === '@dezzlr/shared-ui' ? '@dezzlr/shared' : specifier;
  const name = alias.split('/').slice(0, alias.startsWith('@') ? 2 : 1).join('/');
  const pkg = manifests.get(owner);
  checked++;
  if (!pkg.dependencies?.[name] && !pkg.peerDependencies?.[name] && !(pkg.devDependencies?.[name] && !runtime)) {
    missing.add(file + ' needs ' + name + ' in ' + owner + '/package.json');
  }
}

function scan(dir, owner = '.') {
  const entries = readdirSync(dir, { withFileTypes: true });
  if (entries.some(entry => entry.name === 'package.json')) {
    owner = dir;
    manifests.set(owner, JSON.parse(read(join(dir, 'package.json'))));
  }
  for (const entry of entries) {
    const file = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!['node_modules', 'coverage', 'dist', 'build', 'android', 'ios', 'web-build'].includes(entry.name)
          && (!entry.name.startsWith('.') || entry.name === '.github')) scan(file, owner);
    } else if (/\.[cm]?[jt]sx?$/.test(file)) {
      const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest);
      const runtime = /^(apps\/api|packages\/shared)\/src\//.test(file) && !file.endsWith('.test.ts');
      function visit(node) {
        if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
          if (node.moduleSpecifier) check(owner, file, node.moduleSpecifier.text, runtime);
        } else if (ts.isCallExpression(node) &&
            (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText(source) === 'require')) {
          if (node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) check(owner, file, node.arguments[0].text, runtime);
        } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
          check(owner, file, node.argument.literal.text);
        }
        ts.forEachChild(node, visit);
      }
      visit(source);
    } else if (file.endsWith('.css')) {
      for (const match of read(file).matchAll(/@import\s+['"]([^'"]+)['"]/g)) check(owner, file, match[1]);
    } else if (/Dockerfile$|\.(?:sh|ya?ml)$/.test(file)) {
      for (const match of read(file).matchAll(/(?:require|import)\(['"]([^'"]+)['"]\)/g)) check(owner, file, match[1]);
    }
  }
}
scan('.');
const bins = { nest: '@nestjs/cli', tsc: 'typescript', expo: 'expo', tsx: 'tsx', vite: 'vite', vitest: 'vitest', jest: 'jest', oxlint: 'oxlint' };
for (const [dir, pkg] of manifests) {
  for (const command of Object.values(pkg.scripts ?? {})) {
    for (const segment of command.split('&&')) {
      const bin = segment.trim().split(/\s/)[0];
      if (bins[bin]) check(dir, dir + '/package.json', bins[bin]);
    }
  }
}
// ts-jest is referenced by the transform name rather than by a JS import.
check('apps/api', 'jest.unit.config.cjs', 'ts-jest');
check('apps/customer-mobile', 'tsconfig.json', JSON.parse(read('apps/customer-mobile/tsconfig.json')).extends);
const app = JSON.parse(read('apps/customer-mobile/app.json')).expo;
for (const plugin of app.plugins) check('apps/customer-mobile', 'app.json', Array.isArray(plugin) ? plugin[0] : plugin, true);
check('apps/customer-mobile', 'package.json', manifests.get('apps/customer-mobile').main, true);
check('apps/api', 'nest-cli.json', JSON.parse(read('apps/api/nest-cli.json')).collection);
for (const issue of missing) console.error(issue);
console.log('Checked', checked, 'package references across', manifests.size, 'manifests');
if (missing.size) process.exitCode = 1;
