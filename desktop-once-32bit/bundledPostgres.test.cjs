const assert = require('node:assert/strict');
const test = require('node:test');
const { getVisualCppRuntimeDirectory } = require('./bundledPostgres.cjs');

test('selects the x86 runtime directory from a 64-bit process', () => {
  assert.equal(
    getVisualCppRuntimeDirectory('C:\\Windows', 'x64'),
    'C:\\Windows\\SysWOW64'
  );
});

test('uses System32 when running as a 32-bit process', () => {
  assert.equal(
    getVisualCppRuntimeDirectory('C:\\Windows', 'ia32'),
    'C:\\Windows\\System32'
  );
});
