---
name: gate-repeat
description: How to start and read the gate-repeat workflow (repeat copies of the gate on a pull request, 0006 rule 7). Use before merging a pull request that changes how tests execute, or when asked about gate-repeat runs, copies or the timing job.
---

**Repeat run (`gate-repeat`, 0006 rule 7).** `.github/workflows/gate-repeat.yml`
starts only by hand (its one trigger is `workflow_dispatch`): on GitHub, Actions,
workflow `gate-repeat`, Run workflow. It takes two inputs:

- `runs`: how many copies, a whole number from 1 to 10, default 5.
- `pr`: optional, a pull request number, digits only. Blank tests the branch the
  run was started on. A number tests the merge commit `refs/pull/<pr>/merge`
  pointed at when the run began (what the `gate` check tests), and every job
  checks out that one commit.

A bad value, or a pull request with no merge ref (closed, merged or
conflicting), fails the first job and nothing else starts. The workflow then
runs, in parallel on separate runners:

- **`runs` copies of the gate**, each three jobs, named `repeat <n> static`,
  `repeat <n> integration` and `repeat <n> e2e` (ids `copy-static`,
  `copy-integration`, `copy-e2e`). Each runs the steps of the matching job of
  `gate.yml`, with that job's runner and timeout (15, 15 and 30 minutes); the
  checkout `ref` is the only difference. Copy n is green when its three jobs are
  green; there is no aggregator here. `runs=10` starts 30 copy jobs, plus `plan`
  and `timing`. One red copy does not stop the others. A pin in
  `tests/unit/gate-determinism.test.ts` fails when a copy job and its `gate.yml`
  job drift apart.
- **One `timing` job**, which runs `npm run test:timing` twice, alone
  (`TIMING_LABEL=alone`) and beside three busy loops (`TIMING_LABEL=cpu-load`),
  and prints in its summary the commit, the runner's CPU count and model, for
  each run the exit code of `test:timing` and the load averages before and after,
  and the tables from `timing-results/` (a table can carry `cut short` and
  `not measured` rows: the first call at or over the ceiling ended that test, so
  those rows show no median). It records the exit code instead of
  failing on it, so a slow or failing timing does not turn the job red; the job
  fails only when its setup fails (`npm ci`, `env:init`, the database).

With `pr` set, the jobs run that pull request's own code in this repository:
its `npm ci` scripts, `package.json` scripts, tests and `compose.yaml`. The
workflow references no secret and its token has `contents: read` only. For a
pull request from a fork, read its diff first and start the run from a branch
other than `main`: GitHub scopes the Actions cache by the ref a run starts on
(GitHub's documented behaviour, not something the repository checks), so cache
writes from the fork's code then stay in that branch's scope.

The workflow is never a required check: the required check is `gate`, from
`gate.yml`, and no job of `gate-repeat` is named `gate`. Use it before merging a
pull request that changes how tests execute (§ Git and tickets). At the time of
writing the workflow has not been run on GitHub: it can be started only once its
file is on `main`, so its first run, on `main`, is also its first check.
