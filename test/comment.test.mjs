import assert from 'node:assert/strict';
import { test } from 'node:test';
import { comment, markerOf, startApi } from './helpers.mjs';

const report =
  '## Dependency changes\n\n1 added, 0 removed, 0 updated\n\n### Added\n\n- `semver@7.6.3`\n';
const unchanged = '## Dependency changes\n\nNo changes.\n';
const body = (text, directory) => `${markerOf(directory)}\n${text.trim()}`;
const listing = '/repos/octo/repo/issues/7/comments';

async function withApi(options, callback) {
  const api = await startApi(options);
  try {
    return await callback(api);
  } finally {
    await api.close();
  }
}

const calls = (api) => api.requests.map(({ method, path }) => `${method} ${path}`);

test('creates a comment when the lockfile changed', async () => {
  await withApi({}, async (api) => {
    const result = await comment(api, report);

    assert.equal(result.status, 0);
    assert.deepEqual(calls(api), [`GET ${listing}`, `POST ${listing}`]);
    assert.equal(api.requests[1].body.body, body(report));
    assert.equal(api.requests[1].authorization, 'Bearer secret');
  });
});

test('updates the comment of an earlier run', async () => {
  const comments = [
    { id: 3, body: 'Looks good to me' },
    { id: 5, body: body('## Dependency changes\n\nNo changes.') },
  ];
  await withApi({ comments }, async (api) => {
    const result = await comment(api, report);

    assert.equal(result.status, 0);
    assert.deepEqual(calls(api), [`GET ${listing}`, 'PATCH /repos/octo/repo/issues/comments/5']);
    assert.equal(api.requests[1].body.body, body(report));
  });
});

test('finds the comment of an earlier run on a later page', async () => {
  const comments = Array.from({ length: 150 }, (_, index) => ({
    id: index + 1,
    body: index === 120 ? body(unchanged) : 'Looks good to me',
  }));
  await withApi({ comments }, async (api) => {
    const result = await comment(api, report);

    assert.equal(result.status, 0);
    assert.deepEqual(
      api.requests.map(({ method, page }) => `${method} ${page}`),
      ['GET 1', 'GET 2', 'PATCH null'],
    );
    assert.equal(api.requests[2].path, '/repos/octo/repo/issues/comments/121');
  });
});

test('ignores comments that only quote the marker', async () => {
  const comments = [{ id: 3, body: `> ${markerOf()}\n> ${unchanged.trim()}` }];
  await withApi({ comments }, async (api) => {
    const result = await comment(api, report);

    assert.equal(result.status, 0);
    assert.deepEqual(calls(api), [`GET ${listing}`, `POST ${listing}`]);
  });
});

test('writes no comment when nothing changed and there is none', async () => {
  await withApi({}, async (api) => {
    const result = await comment(api, unchanged, { CHANGED: 'false' });

    assert.equal(result.status, 0);
    assert.deepEqual(calls(api), [`GET ${listing}`]);
  });
});

test('updates the comment when a later push undoes the changes', async () => {
  const comments = [{ id: 5, body: body(report) }];
  await withApi({ comments }, async (api) => {
    const result = await comment(api, unchanged, { CHANGED: 'false' });

    assert.equal(result.status, 0);
    assert.deepEqual(calls(api), [`GET ${listing}`, 'PATCH /repos/octo/repo/issues/comments/5']);
    assert.equal(api.requests[1].body.body, body(unchanged));
  });
});

test('keeps the comments of different folders apart', async () => {
  const comments = [{ id: 5, body: body(report) }];
  await withApi({ comments }, async (api) => {
    const result = await comment(api, report, { WORKING_DIRECTORY: 'apps/web' });

    assert.equal(result.status, 0);
    assert.deepEqual(calls(api), [`GET ${listing}`, `POST ${listing}`]);
    assert.equal(api.requests[1].body.body, body(report, 'apps/web'));
  });
});

test('shortens a long report at a line break', async () => {
  const lines = Array.from({ length: 5000 }, (_, index) => `- \`package-${index}@1.0.0\``);
  const long = `## Dependency changes\n\n5000 added, 0 removed, 0 updated\n\n### Added\n\n${lines.join('\n')}\n`;
  await withApi({}, async (api) => {
    const result = await comment(api, long);

    const sent = api.requests[1].body.body;
    assert.equal(result.status, 0);
    assert.ok(sent.length <= 60000);
    assert.match(
      sent,
      /\n- `package-\d+@1\.0\.0`\n\n_The report is too long for a comment\. Read all of it in the \[job summary\]\(https:\/\/github\.com\/octo\/repo\/actions\/runs\/42\)\._$/,
    );
  });
});

test('warns instead of failing when GitHub refuses the request', async () => {
  await withApi({ status: 403 }, async (api) => {
    const result = await comment(api, report);

    assert.equal(result.status, 0);
    assert.match(
      result.stdout,
      /^::warning::Cannot write the pull request comment\. The report is in the job summary\.%0AGET \/issues\/7\/comments\?per_page=100&page=1 returned 403\. /,
    );
  });
});
