import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const botAccounts = new Set([
  'claude', 'claude-code', 'codex', 'openai-codex', 'copilot', 'copilot-swe-agent',
  'github-copilot', 'cursoragent', 'cursor-agent', 'gemini-code-assist',
  'gemini-cli', 'devin-ai-integration', 'coderabbitai',
]);
const aiName = /^(?:claude (?:code|opus|sonnet|haiku|mythos)(?:\s.*)?|openai codex|codex cli|github copilot|cursor agent|gemini code assist|gemini cli|devin ai|coderabbit(?:\[bot\])?)$/i;
const providerEmail = /^no-?reply@(?:anthropic|openai)\.com$/i;
const fullSha = /^[0-9a-f]{40}$/;

function isAiCoauthor(trailer) {
  const identity = /^\s*(.+?)\s*<([^<>\s]+)>\s*$/.exec(trailer);
  if (!identity) return false;
  const [, name, email] = identity;
  const account = /^(?:\d+\+)?([^@]+)@users\.noreply\.github\.com$/i.exec(email);
  const login = account?.[1]?.toLowerCase().replace(/\[bot\]$/, '');
  return providerEmail.test(email) || aiName.test(name) || botAccounts.has(login);
}

function git(args, cwd) {
  return execFileSync('git', args, {
    cwd, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
    env: {PATH: process.env.PATH, GIT_TERMINAL_PROMPT: '0'},
  });
}

export function findAiCoauthors(base, head, cwd) {
  if (!fullSha.test(base) || !fullSha.test(head)) throw new Error('Expected full commit IDs');
  const format = '%H%x00%(trailers:key=Co-authored-by,valueonly,separator=%x1f)';
  const records = git(['log', '-z', '--format=tformat:' + format, base + '..' + head], cwd).split('\0');
  const flagged = [];
  for (let i = 0; i < records.length - 1; i += 2) {
    const [sha, trailers] = records.slice(i, i + 2);
    if (!fullSha.test(sha) || trailers === undefined) throw new Error('Unexpected Git log output');
    if (trailers.split('\x1f').some(isAiCoauthor)) flagged.push(sha);
  }
  return flagged;
}

async function run() {
  const {GITHUB_EVENT_PATH, GITHUB_REPOSITORY, GITHUB_API_URL, GITHUB_SERVER_URL, GITHUB_RUN_ID, GH_TOKEN} = process.env;
  const {number, pull_request: pr} = JSON.parse(readFileSync(GITHUB_EVENT_PATH, 'utf8'));
  if (!Number.isSafeInteger(number) || number < 1 || pr.base.ref !== 'main'
    || pr.base.repo.full_name !== GITHUB_REPOSITORY || !fullSha.test(pr.base.sha) || !fullSha.test(pr.head.sha)) {
    throw new Error('Unexpected pull request event');
  }
  const head = pr.head.sha;
  const base = pr.base.sha;
  const repoUrl = GITHUB_SERVER_URL + '/' + GITHUB_REPOSITORY;

  async function publishStatus(state, description) {
    const response = await fetch(GITHUB_API_URL + '/repos/' + GITHUB_REPOSITORY + '/statuses/' + head, {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + GH_TOKEN,
        accept: 'application/vnd.github+json',
        'content-type': 'application/json',
        'x-github-api-version': '2022-11-28',
      },
      body: JSON.stringify({
        state, description, context: 'PR attribution', target_url: repoUrl + '/actions/runs/' + GITHUB_RUN_ID,
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error('Could not publish the PR check (HTTP ' + response.status + ')');
  }

  await publishStatus('pending', 'Checking incoming commit messages');
  let flagged;
  try {
    if (git(['rev-parse', 'HEAD']).trim() !== base) throw new Error('The checked-out base changed');
    git(['fetch', '--no-tags', '--no-recurse-submodules', 'origin', 'refs/pull/' + number + '/head']);
    if (git(['rev-parse', 'FETCH_HEAD']).trim() !== head) throw new Error('The PR head changed during review');
    flagged = findAiCoauthors(base, head);
  } catch (error) {
    await publishStatus('error', 'The check could not finish. Re-run it from Actions.');
    throw error;
  }
  if (flagged.length) {
    console.error('Review AI co-author trailers on these commits: ' + flagged.join(', '));
    await publishStatus('failure', 'AI co-author tags need review. See the commits in the check details.');
    process.exitCode = 1;
  } else {
    await publishStatus('success', 'No recognized AI co-author tags in the incoming commits');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run();
