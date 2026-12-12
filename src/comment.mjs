import { readFileSync } from 'node:fs';
import { annotate } from './annotate.mjs';

const {
  CHANGED,
  GITHUB_API_URL,
  GITHUB_REPOSITORY,
  GITHUB_RUN_ID,
  GITHUB_SERVER_URL,
  GITHUB_TOKEN,
  PR_NUMBER,
  REPORT_FILE,
} = process.env;

const marker = `<!-- lockfiles/diff-action ${process.env.WORKING_DIRECTORY || '.'} -->`;
const limit = 60000;
const pageSize = 100;

async function request(method, path, body) {
  const response = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}${path}`, {
    method,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${GITHUB_TOKEN}`,
      'content-type': 'application/json',
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`${method} ${path} returned ${response.status}. ${text.slice(0, 300)}`);
  }
  return response.json();
}

async function findComment() {
  for (let page = 1; ; page++) {
    const comments = await request(
      'GET',
      `/issues/${PR_NUMBER}/comments?per_page=${pageSize}&page=${page}`,
    );
    const found = comments.find((comment) => comment.body?.startsWith(marker));
    if (found || comments.length < pageSize) return found;
  }
}

function bodyOf(report) {
  const body = `${marker}\n${report.trim()}`;
  if (body.length <= limit) return body;

  const url = `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`;
  const cut = body.lastIndexOf('\n', limit - 400);
  return `${body.slice(0, cut)}\n\n_The report is too long for a comment. Read all of it in the [job summary](${url})._`;
}

const body = bodyOf(readFileSync(REPORT_FILE, 'utf8'));

try {
  const existing = await findComment();
  if (existing) {
    await request('PATCH', `/issues/comments/${existing.id}`, { body });
  } else if (CHANGED === 'true') {
    await request('POST', `/issues/${PR_NUMBER}/comments`, { body });
  }
} catch (error) {
  annotate(
    'warning',
    `Cannot write the pull request comment. The report is in the job summary.\n${error.message}`,
  );
}
