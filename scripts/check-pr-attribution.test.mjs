import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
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

test('blocks a tagged PR without failing the workflow, and fails on execution errors', async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'update-center-pr-status-'));
  t.after(() => rmSync(cwd, {recursive: true, force: true}));
  const git = (...args) => execFileSync('git', args, {cwd, encoding: 'utf8', stdio: 'pipe'}).trim();
  const commit = (...messages) => {
    git('-c', 'user.name=Test author', '-c', 'user.email=test@example.net', 'commit',
      '--allow-empty', '--no-gpg-sign', '-q', ...messages.flatMap(message => ['-m', message]));
    return git('rev-parse', 'HEAD');
  };

  git('init', '-q', '-b', 'main');
  const base = commit('Base');
  const head = commit('Incoming commit', 'Co-authored-by: Claude <noreply@anthropic.com>');
  git('update-ref', 'refs/pull/1/head', head);
  git('remote', 'add', 'origin', cwd);
  git('reset', '--hard', base);

  const repository = {full_name: 'test/update-center', owner: {login: 'test'}};
  const pr = {number: 1, base: {ref: 'main', sha: base, repo: repository},
    head: {ref: 'incoming', sha: head, repo: repository}};
  const eventPath = join(cwd, 'event.json');
  writeFileSync(eventPath, JSON.stringify({workflow_run: {
    event: 'pull_request', head_sha: head, head_branch: 'incoming', head_repository: repository,
  }}));

  const statuses = [];
  const server = createServer(async (req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.method === 'GET') {
      res.end(JSON.stringify([pr]));
      return;
    }
    let body = '';
    for await (const chunk of req) body += chunk;
    const {context, state} = JSON.parse(body);
    statuses.push({url: req.url, context, state});
    res.writeHead(201).end('{}');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const checker = fileURLToPath(new URL('./check-pr-attribution.mjs', import.meta.url));
  for (const scenario of [
    {checkout: base, exitCode: 0, status: 'failure'},
    {checkout: head, exitCode: 1, status: 'error'},
  ]) {
    const child = spawn(process.execPath, [checker], {
      cwd, stdio: ['ignore', 'ignore', 'pipe'],
      env: {...process.env, GH_TOKEN: 'test', GITHUB_EVENT_PATH: eventPath,
        GITHUB_API_URL: 'http://127.0.0.1:' + server.address().port, GITHUB_REPOSITORY: repository.full_name,
        GITHUB_SERVER_URL: 'https://github.example.net', GITHUB_RUN_ID: '1', GITHUB_SHA: scenario.checkout},
    });
    let stderr = '';
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    const [exitCode] = await once(child, 'close');
    assert.equal(exitCode, scenario.exitCode, stderr);
    const route = '/repos/test/update-center/statuses/' + head;
    assert.deepEqual(statuses.splice(0), ['pending', scenario.status].map(state => ({
      url: route, context: 'PR attribution', state,
    })));
  }
});
