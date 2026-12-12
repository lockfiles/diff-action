import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { annotate } from './annotate.mjs';

const { BASE, DIFF_PACKAGE, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY, RUNNER_TEMP } = process.env;
const directory = process.env.WORKING_DIRECTORY || '.';

function fail(message) {
  annotate('error', message);
  process.exit(1);
}

function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.error) fail(`Cannot run ${command}. ${result.error.message}`);
  return result;
}

function git(...args) {
  return run('git', args);
}

function resolveBase(base) {
  const local = git('rev-parse', '--verify', '--quiet', '--end-of-options', `${base}^{commit}`);
  if (local.status === 0) return local.stdout.trim();

  const fetched = git('fetch', '--no-tags', '--depth=1', '--quiet', 'origin', '--', base);
  if (fetched.status !== 0) {
    fail(
      `Cannot fetch "${base}" from origin. Check out with fetch-depth: 0 or set another base.\n${fetched.stderr.trim()}`,
    );
  }
  return git('rev-parse', '--verify', 'FETCH_HEAD^{commit}').stdout.trim();
}

if (!BASE) {
  fail('There is no pull request to take the base from. Set the base input.');
}

const commit = resolveBase(BASE);
const { bin } = JSON.parse(readFileSync(join(DIFF_PACKAGE, 'package.json'), 'utf8'));
const cli = join(DIFF_PACKAGE, bin['lofi-diff']);
const result = run(process.execPath, [
  cli,
  '--from',
  commit,
  '--format',
  'markdown',
  '--exit-code',
]);

if (result.status !== 0 && result.status !== 1) {
  fail(result.stderr.trim() || 'lofi-diff failed.');
}

const report =
  directory === '.'
    ? result.stdout
    : result.stdout.replace(
        '## Dependency changes',
        () => `## Dependency changes in \`${directory}\``,
      );
const reportFile = join(RUNNER_TEMP, 'lockfiles-diff-report.md');

writeFileSync(reportFile, report);
appendFileSync(GITHUB_STEP_SUMMARY, `${report}\n`);
appendFileSync(GITHUB_OUTPUT, `changed=${result.status === 1}\nreport-file=${reportFile}\n`);
