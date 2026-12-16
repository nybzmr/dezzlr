import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const mobile = createRequire(new URL('../apps/customer-mobile/package.json', import.meta.url));
const expo = createRequire(mobile.resolve('expo'));
const fingerprint = createRequire(expo.resolve('@expo/fingerprint'));
const svg = createRequire(mobile.resolve('react-native-svg'));
const selectors = createRequire(svg.resolve('css-select'));

// Remove the temporary pins and revisit these checks when the parents support
// the updated majors. Exercise the CommonJS consumers used in this workspace.
test('Expo fingerprint resolves the reviewed glob matcher and respects ignore paths', () => {
  assert.equal(fingerprint('minimatch/package.json').version, '11.0.13');
  const { Minimatch } = fingerprint('minimatch');
  const ignore = new Minimatch('**/build/**');
  assert.equal(ignore.match('android/app/build/outputs/app.apk'), true);
  assert.equal(ignore.match('android/app/src/main/AndroidManifest.xml'), false);
});

test('React Native SVG can match paths with the updated selector parser', () => {
  assert.equal(selectors('css-what/package.json').version, '8.1.0');
  const match = svg('css-select').compile('svg > path.food:not([hidden])');
  const node = {
    type: 'tag', name: 'path', attribs: { class: 'food' },
    parent: { type: 'tag', name: 'svg', attribs: {} },
  };
  assert.equal(match(node), true);
  node.attribs.hidden = '';
  assert.equal(match(node), false);
});
