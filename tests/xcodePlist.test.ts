import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

// Exercise the CommonJS loader used by xcode, including the resolved transitive override.
const fromXcode = createRequire(require.resolve('xcode'));
const plist: typeof import('simple-plist').default = fromXcode('simple-plist');

test('xcode can read the selected Core Data model from XML and binary plists', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'alreadyup-plist-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, '.xccurrentversion');
  const model = { _XCCurrentVersionName: 'モデル & 2.xcdatamodel' };

  writeFileSync(file, '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<plist version="1.0"><dict><key>_XCCurrentVersionName</key>' +
    '<string>モデル &amp; 2.xcdatamodel</string></dict></plist>');
  assert.equal(plist.readFileSync<typeof model>(file)._XCCurrentVersionName, model._XCCurrentVersionName);

  plist.writeBinaryFileSync(file, model);
  assert.equal(plist.readFileSync<typeof model>(file)._XCCurrentVersionName, model._XCCurrentVersionName);
  assert.equal(plist.parse<typeof model>(plist.stringify(model))._XCCurrentVersionName, model._XCCurrentVersionName);
});
