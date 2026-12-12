import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { changeLockfile, compare, createProject, git, temporaryDirectory } from './helpers.mjs';

test('reports the changes of a lockfile', async () => {
  const project = await createProject();
  await changeLockfile(project);

  const result = await compare(project);

  assert.equal(result.status, 0);
  assert.equal(result.outputs.changed, 'true');
  assert.equal(result.outputs['report-file'], join(result.temp, 'lockfiles-diff-report.md'));
  assert.match(result.report, /^## Dependency changes\n\n1 added, 1 removed, 4 updated\n/);
  assert.equal(result.summary, `${result.report}\n`);
});

test('reports a lockfile without changes', async () => {
  const project = await createProject();

  const result = await compare(project);

  assert.equal(result.status, 0);
  assert.equal(result.outputs.changed, 'false');
  assert.equal(result.report, '## Dependency changes\n\nNo changes.\n');
  assert.equal(result.summary, `${result.report}\n`);
});

test('names the folder in the title when it is not the root', async () => {
  const project = await createProject('apps/web');
  await changeLockfile(project);

  const result = await compare(project, { WORKING_DIRECTORY: 'apps/web' });

  assert.equal(result.outputs.changed, 'true');
  assert.match(result.report, /^## Dependency changes in `apps\/web`\n\n1 added/);
});

test('fetches a base that is missing in a shallow clone', async () => {
  const origin = await createProject();
  await changeLockfile(origin);
  await git(origin.repository, 'add', '.');
  await git(origin.repository, 'commit', '--quiet', '--message', 'after');
  const clone = await temporaryDirectory();
  await git(clone, 'clone', '--quiet', '--depth=1', pathToFileURL(origin.repository).href, '.');

  const result = await compare({ directory: clone, base: origin.base });

  assert.equal(result.status, 0);
  assert.equal(result.outputs.changed, 'true');
  assert.match(result.report, /1 added, 1 removed, 4 updated/);
});

test('fails without a base', async () => {
  const project = await createProject();

  const result = await compare(project, { BASE: '' });

  assert.equal(result.status, 1);
  assert.equal(
    result.stdout,
    '::error::There is no pull request to take the base from. Set the base input.\n',
  );
  assert.deepEqual(result.outputs, {});
});

test('fails when the base cannot be fetched', async () => {
  const project = await createProject();

  const result = await compare(project, { BASE: 'missing-branch' });

  assert.equal(result.status, 1);
  assert.match(result.stdout, /^::error::Cannot fetch "missing-branch" from origin\./);
  assert.deepEqual(result.outputs, {});
});

test('fails with the message of lofi-diff when the base has no lockfile', async () => {
  const project = await createProject();
  await git(project.repository, 'rm', '--quiet', 'package-lock.json');
  await git(project.repository, 'commit', '--quiet', '--message', 'remove');
  const base = await git(project.repository, 'rev-parse', 'HEAD');
  await changeLockfile(project);

  const result = await compare({ ...project, base });

  assert.equal(result.status, 1);
  assert.match(
    result.stdout,
    /^::error::lofi-diff: Cannot read "package-lock\.json" at Git revision "[0-9a-f]{40}"\. The lockfile must exist at the same path in both versions\./,
  );
  assert.deepEqual(result.outputs, {});
  assert.equal(result.summary, '');
});
