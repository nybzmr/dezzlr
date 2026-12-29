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

test('React Native SVG can select XML descendants through the default export', () => {
  const select = svg('css-select').default;
  const gradient = { type: 'tag', name: 'linearGradient', attribs: { id: 'fill' }, children: [] };
  const root = { type: 'tag', name: 'svg', attribs: {}, children: [gradient] };
  gradient.parent = root;
  assert.deepEqual(select('linearGradient#fill', root, { xmlMode: true }), [gradient]);
  assert.deepEqual(select('lineargradient', root, { xmlMode: true }), []);
});

test('Expo Xcode tooling can round-trip XML and binary property lists', () => {
  const plugins = createRequire(expo.resolve('@expo/config-plugins'));
  const xcode = createRequire(plugins.resolve('xcode'));
  const plist = xcode('simple-plist');
  const settings = {
    CFBundleDisplayName: 'Dezzlr & Partners',
    UIBackgroundModes: ['remote-notification'],
    UIRequiresFullScreen: true,
  };
  assert.deepEqual(plist.parse(plist.stringify(settings)), settings);
  assert.deepEqual(plist.parse(plist.bplistCreator(settings)), settings);
});
