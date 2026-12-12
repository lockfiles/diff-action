import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const directories = [];

after(() =>
  Promise.all(directories.map((directory) => rm(directory, { recursive: true, force: true }))),
);

export const diffPackage = join(root, 'node_modules', '@lockfiles', 'diff');

export const markerOf = (directory = '.') => `<!-- lockfiles/diff-action ${directory} -->`;

export async function temporaryDirectory() {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'diff-action-')));
  directories.push(directory);
  return directory;
}

export async function git(cwd, ...args) {
  const identity = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com'];
  const { stdout } = await exec('git', [...identity, ...args], { cwd });
  return stdout.trim();
}

const fixture = (name) => join(root, 'test', 'fixtures', name, 'package-lock.json');

export async function createProject(subdirectory = '.') {
  const repository = await temporaryDirectory();
  const directory = join(repository, subdirectory);
  await mkdir(directory, { recursive: true });
  await git(repository, 'init', '--quiet', '--initial-branch=main');
  await copyFile(fixture('before'), join(directory, 'package-lock.json'));
  await git(repository, 'add', '.');
  await git(repository, 'commit', '--quiet', '--message', 'before');
  return { repository, directory, base: await git(repository, 'rev-parse', 'HEAD') };
}

export function changeLockfile(project) {
  return copyFile(fixture('after'), join(project.directory, 'package-lock.json'));
}

export async function run(script, env, cwd) {
  const file = join(root, 'src', script);
  try {
    const { stdout, stderr } = await exec(process.execPath, [file], {
      cwd,
      env: { PATH: process.env.PATH, ...env },
    });
    return { status: 0, stdout, stderr };
  } catch (error) {
    return { status: error.code, stdout: error.stdout, stderr: error.stderr };
  }
}

const read = (file) => readFile(file, 'utf8').catch(() => '');

export async function compare(project, env = {}, cwd = project.directory) {
  const temp = await temporaryDirectory();
  const result = await run(
    'compare.mjs',
    {
      BASE: project.base,
      DIFF_PACKAGE: diffPackage,
      GITHUB_OUTPUT: join(temp, 'output'),
      GITHUB_STEP_SUMMARY: join(temp, 'summary'),
      RUNNER_TEMP: temp,
      ...env,
    },
    cwd,
  );
  const lines = (await read(join(temp, 'output'))).split('\n').filter(Boolean);
  return {
    ...result,
    temp,
    outputs: Object.fromEntries(lines.map((line) => line.split(/=(.*)/s).slice(0, 2))),
    report: await read(join(temp, 'lockfiles-diff-report.md')),
    summary: await read(join(temp, 'summary')),
  };
}

export async function startApi({ comments = [], status = 200 } = {}) {
  const requests = [];
  const server = createServer(async (request, response) => {
    let text = '';
    for await (const chunk of request) text += chunk;
    const body = text ? JSON.parse(text) : undefined;
    const url = new URL(request.url, 'http://localhost');
    requests.push({
      method: request.method,
      path: url.pathname,
      page: url.searchParams.get('page'),
      authorization: request.headers.authorization,
      body,
    });

    const send = (code, data) => {
      response.writeHead(code, { 'content-type': 'application/json' });
      response.end(JSON.stringify(data));
    };

    if (status !== 200) return send(status, { message: 'Resource not accessible by integration' });
    if (request.method === 'GET') {
      const page = Number(url.searchParams.get('page'));
      return send(200, comments.slice((page - 1) * 100, page * 100));
    }
    if (request.method === 'POST') return send(201, { id: 999, body: body.body });
    return send(200, { id: Number(url.pathname.split('/').at(-1)), body: body.body });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    requests,
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

export async function comment(api, report, env = {}) {
  const temp = await temporaryDirectory();
  const file = join(temp, 'report.md');
  await writeFile(file, report);
  return run(
    'comment.mjs',
    {
      CHANGED: 'true',
      GITHUB_API_URL: api.url,
      GITHUB_REPOSITORY: 'octo/repo',
      GITHUB_RUN_ID: '42',
      GITHUB_SERVER_URL: 'https://github.com',
      GITHUB_TOKEN: 'secret',
      PR_NUMBER: '7',
      REPORT_FILE: file,
      ...env,
    },
    temp,
  );
}
