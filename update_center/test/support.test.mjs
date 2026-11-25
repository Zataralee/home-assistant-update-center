import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { UpdateQueue } from '../queue.mjs';
import { issueSupport } from '../support.mjs';

test('diagnostics are absent until explicitly enabled, including on old journals', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'update-center-privacy-'));
  const journal = join(folder, 'journal.json');
  t.after(() => { rmSync(journal, {force: true}); rmdirSync(folder); });
  const queue = new UpdateQueue({}, journal);
  assert.equal(queue.state.settings.shareDiagnostics, false);
  writeFileSync(journal, JSON.stringify({...queue.state, settings: {enabled: true}}));
  const migrated = new UpdateQueue({}, journal);
  assert.equal(migrated.state.settings.enabled, true);
  assert.equal(issueSupport(migrated.state, '0.1.1').diagnostics, null);
  migrated.setSharing(true);
  assert.deepEqual(issueSupport(new UpdateQueue({}, journal).state, '0.1.1').diagnostics.recentOperations, []);
  migrated.setSharing(false);
  assert.equal(issueSupport(new UpdateQueue({}, journal).state, '0.1.1').diagnostics, null);
});

test('diagnostic history has a strict allowlist and size limit', () => {
  const privateValue = 'secret-and-house-details';
  const history = Array.from({length: 12}, () => ({
    id: privateValue, name: privateValue, date: privateValue, operation: 'install', outcome: 'failed',
    step: 'backup-submitted', item: {category: 'app', key: privateValue, name: privateValue,
      from: privateValue, to: privateValue, backupSlug: privateValue, detail: privateValue},
  }));
  history[1] = {operation: privateValue, outcome: privateValue, step: privateValue, item: {category: privateValue}};
  const support = issueSupport({settings: {shareDiagnostics: true}, history}, '0.1.1');
  assert.equal(support.diagnostics.recentOperations.length, 8);
  assert.deepEqual(support.diagnostics.recentOperations[0], {
    category: 'app', operation: 'install', outcome: 'failed', step: 'backup-submitted', backupRecorded: true,
  });
  assert.equal(support.diagnostics.recentOperations[1].category, 'unknown');
  assert.equal(JSON.stringify(support).includes(privateValue), false);
});
