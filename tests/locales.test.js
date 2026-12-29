// Every language has every string, with the same placeholders.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '..', '_locales');
const langs = fs.readdirSync(dir);
const load = (lang) => JSON.parse(fs.readFileSync(path.join(dir, lang, 'messages.json'), 'utf8'));
const placeholders = (s) => (s.match(/\$\d/g) || []).sort().join(',');

test('all locales have the same keys and placeholders as English', () => {
  const en = load('en');
  assert.ok(langs.length >= 3);
  for (const lang of langs) {
    const msgs = load(lang);
    assert.deepEqual(Object.keys(msgs).sort(), Object.keys(en).sort(), `${lang} keys`);
    for (const key of Object.keys(en)) {
      assert.ok(msgs[key].message.trim(), `${lang}/${key} is empty`);
      assert.equal(placeholders(msgs[key].message), placeholders(en[key].message), `${lang}/${key} placeholders`);
    }
  }
});

test('store description fits the 132-character limit', () => {
  for (const lang of langs) assert.ok(load(lang).extDescription.message.length <= 132, lang);
});

test('manifest references files that exist', () => {
  const root = path.join(__dirname, '..');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  const files = [
    ...Object.values(manifest.icons),
    manifest.action.default_popup,
    manifest.background.service_worker,
    ...manifest.content_scripts.flatMap((c) => [...c.js, ...c.css]),
  ];
  for (const f of files) assert.ok(fs.existsSync(path.join(root, f)), f);
});

test('every string the code asks for exists, and every string is used', () => {
  const root = path.join(__dirname, '..');
  const srcDir = path.join(root, 'src');
  const code = fs.readdirSync(srcDir).filter((f) => /\.(js|html)$/.test(f))
    .map((f) => fs.readFileSync(path.join(srcDir, f), 'utf8')).join('\n')
    + fs.readFileSync(path.join(root, 'manifest.json'), 'utf8');
  const en = JSON.parse(fs.readFileSync(path.join(root, '_locales/en/messages.json'), 'utf8'));
  const asked = new Set([
    ...[...code.matchAll(/\bt\(\s*'([A-Za-z_]+)'(?!\s*\+)/g)].map((m) => m[1]),
    ...[...code.matchAll(/data-i18n(?:-label)?="([A-Za-z_]+)"/g)].map((m) => m[1]),
    ...[...code.matchAll(/__MSG_([A-Za-z_]+)__/g)].map((m) => m[1]),
  ]);
  assert.deepEqual([...asked].filter((k) => !en[k]), [], 'missing strings');
  const RUNTIME_PREFIXES = ['level_', 'lang_', 'langIn_', 'prompt_', 'promptName_'];
  // Keys built at runtime: 'level_' + level, 'lang_' + code, and key + 'One' for counts of exactly one.
  const unused = Object.keys(en).filter((k) => !RUNTIME_PREFIXES.some((pre) => k.startsWith(pre)) && !k.endsWith('One') && !code.includes(`'${k}'`) && !code.includes(`"${k}"`) && !code.includes(`__MSG_${k}__`));
  assert.deepEqual(unused, [], 'unused strings');
});
