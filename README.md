<div align="center">
  <h1>Lockfile Diff</h1>
  <p>
    <a href="https://github.com/lockfiles/diff-action/actions/workflows/test.yml"><img alt="Test" src="https://img.shields.io/github/actions/workflow/status/lockfiles/diff-action/test.yml?branch=main&style=flat-square" /></a>
  </p>
  <p>
    <b>· See what a pull request changes in your lockfile ·</b>
  </p>
</div>

Comments the **dependency changes** of a pull request: which packages were added, removed or updated. It works with the lockfiles of npm, pnpm, yarn and bun and is built on [`@lockfiles/diff`](https://github.com/lockfiles/tools/tree/main/packages/diff).

> ## Dependency changes
>
> 1 added, 1 removed, 4 updated
>
> ### Updated
>
> | Package      | Before | After  | Change          |
> | ------------ | ------ | ------ | --------------- |
> | `picocolors` | 1.1.1  | 1.0.1  | minor downgrade |
> | `react`      | 18.2.0 | 18.3.1 | minor upgrade   |
> | `react-dom`  | 18.2.0 | 18.3.1 | minor upgrade   |
> | `typescript` | 5.5.4  | 5.6.3  | minor upgrade   |
>
> ### Added
>
> - `semver@7.6.3`
>
> ### Removed
>
> - `lodash@4.17.20`

## Usage

```yaml
on: pull_request

permissions:
  contents: read
  pull-requests: write

jobs:
  lockfile:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: lockfiles/diff-action@v1
```

The Action finds the lockfile and compares it with the one at the base of the pull request. The report goes to the job summary. If the lockfile has changes, it is also written as a comment, which is updated on every push. When a later push undoes the changes, the comment says `No changes.`

Don't limit the workflow with `paths:`. The Action only comments when the lockfile has changes, and it has to run to update an existing comment.

## Inputs

| Input               | Default               | Description                                                                                                          |
| ------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `base`              | base of the PR        | Git revision to compare with. A commit, branch or tag. Required when the workflow doesn't run for a pull request.    |
| `working-directory` | `.`                   | Folder to start looking for the lockfile in. The search goes up to the repository root.                              |
| `comment`           | `true`                | Write the report as a comment. Set it to `false` for the job summary only, then `pull-requests: write` isn't needed. |
| `fail-on-change`    | `false`               | Fail the job when the lockfile has changes.                                                                          |
| `version`           | `latest`              | Version of `@lockfiles/diff` to use. Pin it for reproducible reports.                                                |
| `github-token`      | `${{ github.token }}` | Token to write the comment with.                                                                                     |

## Outputs

| Output    | Description                                              |
| --------- | -------------------------------------------------------- |
| `changed` | `true` when the lockfile has changes, otherwise `false`. |

```yaml
- id: lockfile
  uses: lockfiles/diff-action@v1
- if: steps.lockfile.outputs.changed == 'true'
  run: echo 'The lockfile has changed.'
```

## Examples

### Several lockfiles

Each folder gets its own report and its own comment.

```yaml
- uses: lockfiles/diff-action@v1
  with:
    working-directory: apps/web
- uses: lockfiles/diff-action@v1
  with:
    working-directory: apps/api
```

### Fail when the lockfile changes

```yaml
- uses: lockfiles/diff-action@v1
  with:
    fail-on-change: true
```

### Compare with the previous commit

Outside of pull requests there is no base to take, so set it. `HEAD~1` needs a checkout of two commits.

```yaml
on: push

jobs:
  lockfile:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 2
      - uses: lockfiles/diff-action@v1
        with:
          base: HEAD~1
```

## Notes

- The lockfile has to exist at the same path in both versions. A pull request that adds the first lockfile or switches the package manager fails with an error. Compare the two files locally instead: `npx @lockfiles/diff package-lock.json pnpm-lock.yaml`.
- The default checkout is enough, even if it is shallow. The Action fetches the base commit with the credentials of `actions/checkout`, so keep its default `persist-credentials`.
- Pull requests from forks get a read-only token. The comment is skipped with a warning and the report stays in the job summary.
- A report that doesn't fit into a comment is cut and links to the job summary.
- The Action only reads the lockfile. It doesn't install or run your dependencies.
- It talks to the npm registry to install `@lockfiles/diff` and to GitHub to write the comment and, if the checkout doesn't have it, to fetch the base. Nothing else.
- Self-hosted runners need Git and Node.js 20 or newer with npm. Windows runners are not tested.

Preview the report on your machine: `npx @lockfiles/diff --from main --format markdown`.

## License

[MIT](LICENSE)
