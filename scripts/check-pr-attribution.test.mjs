import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {findAiCoauthors} from './check-pr-attribution.mjs';

test('checks Git trailers on incoming commits and allows human co-authors', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'update-center-pr-test-'));
  t.after(() => rmSync(cwd, {recursive: true, force: true}));
  const git = (...args) => execFileSync('git', args, {cwd, encoding: 'utf8'}).trim();
  const commit = (subject, ...paragraphs) => {
    git('-c', 'user.name=Test author', '-c', 'user.email=test@example.net', 'commit',
      '--allow-empty', '--no-gpg-sign', '-qm', subject, ...paragraphs.flatMap(p => ['-m', p]));
    return git('rev-parse', 'HEAD');
  };

  git('init', '-q');
  const base = commit('History already on the base', 'Co-authored-by: Claude <noreply@anthropic.com>');
  const human = commit('Human co-author', 'Co-authored-by: Claude Martin <claude@example.net>');
  const mentions = commit('Describe a format',
    'Co-authored-by: Claude <noreply@anthropic.com>\nThis is an example in the body.');
  const claude = commit('Claude co-author',
    'Co-authored-by: Test human <human@example.net>\nco-authored-by: Claude Mythos 5.2 <noreply@anthropic.com>');
  const copilot = commit('Copilot co-author',
    'Co-authored-by: QA contributor <123+copilot[bot]@users.noreply.github.com>');

  assert.deepEqual(findAiCoauthors(base, base, cwd), []);
  assert.deepEqual(findAiCoauthors(base, human, cwd), []);
  assert.deepEqual(findAiCoauthors(base, mentions, cwd), []);
  assert.deepEqual(findAiCoauthors(base, copilot, cwd), [copilot, claude]);
});
