/**
 * Unzipping an upload (src/dama/upload/routes.js extractZip): files and folders come out; a symbolic-link entry
 * is never made, so a file "inside" it cannot land outside the target (the extract-zip advisories,
 * GHSA-jmr9-qjv8-65gv / GHSA-7pqw-9j4j-h8q3). Needs the system `zip` command; skipped without it.
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { extractZip } = require('../src/dama/upload/routes');

let passed = 0;
async function test(name, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dms-unzip-'));
  try { await fn(dir); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { console.error(`  ✗ ${name}\n    ${e.stack}`); process.exitCode = 1; }
  finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

(async () => {
  console.log('extract zip');
  try { execFileSync('zip', ['-v'], { stdio: 'ignore' }); } catch (e) { console.log('  - skipped: no zip command'); return; }

  await test('files and folders are extracted', async (dir) => {
    const src = path.join(dir, 'src');
    fs.mkdirSync(path.join(src, 'data/deep'), { recursive: true });
    fs.writeFileSync(path.join(src, 'data/a.csv'), 'x,y\n1,2\n');
    fs.writeFileSync(path.join(src, 'data/deep/b.geojson'), '{}');
    execFileSync('zip', ['-qr', path.join(dir, 'up.zip'), 'data'], { cwd: src });
    await extractZip(path.join(dir, 'up.zip'), path.join(dir, 'out'));
    assert.strictEqual(fs.readFileSync(path.join(dir, 'out/data/a.csv'), 'utf8'), 'x,y\n1,2\n');
    assert.ok(fs.existsSync(path.join(dir, 'out/data/deep/b.geojson')));
  });

  await test('a symbolic link in the archive is not made, and nothing is written through it', async (dir) => {
    const src = path.join(dir, 'src');
    const outside = path.join(dir, 'outside');
    fs.mkdirSync(src);
    fs.mkdirSync(outside);
    fs.symlinkSync(outside, path.join(src, 'link'));
    fs.writeFileSync(path.join(src, 'keep.csv'), 'a\n');
    execFileSync('zip', ['-qy', path.join(dir, 'one.zip'), 'link', 'keep.csv'], { cwd: src });
    // the second half of the attack: a file whose name goes through the link
    fs.unlinkSync(path.join(src, 'link'));
    fs.mkdirSync(path.join(src, 'link'));
    fs.writeFileSync(path.join(src, 'link/evil.txt'), 'pwned');
    execFileSync('zip', ['-q', path.join(dir, 'one.zip'), 'link/evil.txt'], { cwd: src });
    const out = path.join(dir, 'out');
    await extractZip(path.join(dir, 'one.zip'), out);
    assert.ok(fs.existsSync(path.join(out, 'keep.csv')));
    assert.ok(!fs.lstatSync(path.join(out, 'link')).isSymbolicLink(), 'no link made');
    assert.ok(!fs.existsSync(path.join(outside, 'evil.txt')), 'nothing written outside');
  });

  console.log(`\n${passed} passed${process.exitCode ? ', with failures' : ''}`);
})();
