# 111. A `next` prerelease channel publishes main nightly

- Status: **Accepted** (2026-10-13)
- Date: 2026-10-13
- Deciders: Pascal Garber
- Related: ADR [0008](0008-release-versioning-policy.md) (release-train versioning);
  `.github/workflows/release.yml` (`publish-next`); `scripts/next-channel-version.mjs`;
  `scripts/decide-next-publish.mjs` (the three skip guards);
  [docs/publishing.md](../publishing.md); consumer guidance in
  [docs/consuming-the-next-channel.md](../consuming-the-next-channel.md)
- Amended 2026-12-12: decision 7 and the 12-package exclusion in Consequences — the dedicated-job
  packages now ride the channel (`release-prebuilds.yml`, see "Amendment" below)
- Extended by: ADR [0145](0145-latest-publishes-exact-intra-repo-pins.md) — decision 4's spec
  rewrite now also runs for `latest` (`--pins-only`)

## Context

`@gjsify/*` ships as one release train (ADR 0008). The only way code on `main` reaches a consumer
app is a release cut: a tag, a 16-job `release.yml` run, GitHub release assets. That is the right
granularity for a published version and the wrong one for the apps built against the platform in
the same workspace — Learn6502, beifahrer, steuererklaerung. A fix those apps need lands on `main`
and then waits for a cut that bundles it with everything else, which is both slow and an incentive
to cut releases for one fix.

The workarounds in use are worse than the problem. A `link:` or `file:` dep on a local checkout
only works on the one machine that has it, and never in the app's own CI. A git dep on `main`
bypasses the build: the published packages ship `lib/` and a `dist/cli.gjs.mjs` that are gitignored,
so a git dep installs a tree with no compiled output. Vendoring a tarball by hand is a release cut
with no provenance.

What is missing is a channel: a version that exists on npm, is installable by name, carries main's
code, and is unmistakably not a release.

## Decision

1. **Dist-tag `next`, published nightly at 03:00 Europe/Berlin.** The trigger is
   `on.schedule` with `timezone: Europe/Berlin` declared on the cron, plus `workflow_dispatch`
   with `publish_next=true` for the day that cannot wait. `latest` is never moved by it. The
   timezone is DECLARED rather than emulated: the alternative, two UTC crons plus a
   `TZ=Europe/Berlin date +%H` guard in the job, is a shell condition that publishes twice or not
   at all on the two DST switch days a year.
   *(This replaced a `workflow_run` trigger on every green `GJS` run of `main` — a ~35 min
   218-package sweep per merge, which also put a pending `next` run in the release's concurrency
   group. See the consequences and "Alternatives rejected".)*

   **A scheduled run asks what the old trigger answered for free.**
   `scripts/decide-next-publish.mjs` runs three guards before anything is built: a release run in
   progress or queued → stand aside; main's HEAD already the commit the live `next` was built from
   → nothing to publish; `main.yml` not `success` on that commit → the channel does not carry code
   CI rejected. The fail directions deliberately differ by question. Unreadable *run history* is
   not permission, so it skips — bounded at one day, because the schedule fires again. An
   unreadable *registry* reads as stale, so it publishes: a channel that cannot prove it is fresh
   must assume it is not. `--force` (the dispatch path) overrides the first two, never the
   release-in-flight guard. The source commit is readable at all because
   `next-channel-version.mjs --write --source-sha` writes `gitHead` into every manifest, which
   survives `gjsify pack` into the tarball manifest `gjsify publish` builds the version document
   from — measured, not assumed.
2. **Version scheme `<next patch of root version>-next.<github.run_number>`** — today
   `0.63.1-next.N`. It sorts above every `0.63.0*` and below the eventual stable `0.63.1`, and `N`
   is monotonic per repository, so a `next` version never has to be compared against another one to
   know which is newer. Nothing derives it from git tags, so `release-it` is unaffected.
3. **Nothing is committed.** `scripts/next-channel-version.mjs --write` rewrites the CI checkout
   only: every manifest `version`, and every `workspace:^`/`workspace:~` spec to `workspace:*`.
   `main` never carries a prerelease version, and the release train's state stays exactly the tags.
4. **Intra-repo deps are pinned EXACTLY in a next tarball.** That is what the spec rewrite buys: a
   caret pin `^0.63.1-next.42` also admits the stable `0.63.1`, so an app on the channel would
   silently resolve a mixed stable/prerelease closure. `workspace:*` makes `gjsify pack`'s
   `rewriteWorkspaceDeps` emit the exact version, so `npm i @gjsify/cli@next` resolves an
   all-`next` closure. This is a deliberate local deviation from ADR 0008 decision 2 (published
   `workspace:^`), and it serves the same goal: the train's coherence, enforced harder on a channel
   where two adjacent versions are minutes apart.
5. **Every publishable package, every run — one version per run.** 218 packages. Nothing decides
   *which* packages to publish: with exact pins, a partial sweep would publish a
   `@gjsify/cli@0.63.1-next.42` whose siblings were never published at `-next.42`. The
   affected-classifier that used to answer "is this merge worth a run" is gone with the per-merge
   trigger — a nightly spans any number of merges, so its `HEAD~1` diff base was the wrong
   question.
6. **It lives in `release.yml`, as a trigger and a job.** Every Trusted Publisher on npmjs.com is
   registered against the workflow *filename* (npm's OIDC claim is `workflow_ref`'s basename, and
   `gjsify trust` defaults to `release.yml`). A `next.yml` would need all ~218 packages re-trusted
   by hand before its first publish could succeed. `concurrency` is workflow-level too, so only a
   trigger in this file can be ordered against a release sweep.
7. **npm only.** No GitHub release, no tag, no release asset. ~~No `@gjsify/napi` /
   `@gjsify/node-gi` / `*-runtime-*` prebuild~~ — superseded, see "Amendment": the 12 dedicated-job
   packages are published to `next` too. The sweep job still holds narrower permissions than
   `publish` — `contents: read`, no `actions: write`.

## Consequences

- An app pins `"@gjsify/cli": "next"`, runs `gjsify install`, and is on main's code **as of last
  night**. `install` locks the exact version it resolved, so a lockfile still describes one tree.
- **The channel LAGS main by up to a day, and that is the trade.** A fix merged at 10:00 reaches
  `next` at 03:00 the following morning. The escape hatch is `workflow_dispatch` with
  `publish_next=true`, which runs the same sweep immediately and skips the freshness and CI guards
  — the two things a human asking has already accounted for. What it does not skip is the
  release-in-flight guard; an urgent `next` is still not worth landing in the middle of a release.
- Going back is `"@gjsify/cli": "^0.63.0"` and an install — no republish, because `latest` was never
  touched.
- **Right after a stable cut, dist-tag `next` points BELOW `latest` for a while:** `0.63.1-next.99`
  is less than the `0.63.1` the cut just published. An app on the channel is briefly behind the
  release — until the next nightly publishes `0.63.2-next.N`, so the window is now up to a day
  rather than up to a merge. Not worth automating around; worth knowing before reading it as a bug.
- `next` versions accumulate on the registry and are never unpublished. Each is a legitimate
  immutable version; only the dist-tag moves.
- `release-it --preRelease=next` by hand would mint a colliding preid. Use the channel or cut a
  stable release; a hand-rolled `next` prerelease is now a name collision.
- ~~The 12 prebuild packages are a real exclusion~~ — no longer; see "Amendment".
- A red `publish-next` means the channel is stale. It is not a release gate and blocks nothing.
- Runner cost is now ONE ~35 min 218-package sweep a day, not one per merge, and the nights nothing
  landed cost nothing at all — the freshness guard skips before the install. The dedicated legs
  (Amendment) add to a night that publishes; they cost nothing on a night that skips.

## Amendment (2026-12-12): the dedicated-job packages ride the channel

A `next` closure without them was incomplete: `@gjsify/cli@next` fetches the gtk/node runtime of the
exact version it is, and an app on `next` that needs a main-only fix inside `@gjsify/node-gi` waited
for a release cut. So a night that publishes now publishes all of it.

- **One text, two callers.** The 17 dedicated jobs moved verbatim into `release-prebuilds.yml`
  (`workflow_call`). `release.yml` calls it as `prebuilds` (`latest`, `needs: publish`, same gate, ref
  and plan flags as before) and as `next-prebuilds` (`next`, all legs). Inputs: `ref`, `dist_tag`,
  `cli_dist_tag`, the plan flags. The tag is `$DIST_TAG`, never a literal.
- **Trusted Publishing is unchanged.** For a reusable workflow npm validates the CALLING workflow:
  "validation checks the calling workflow's name instead of the workflow that actually contains the
  publish command" (<https://docs.npmjs.com/trusted-publishers/>, Troubleshooting), i.e. `release.yml`.
  `id-token: write` must be granted in both files and is. No package is re-registered. If this ever
  proves wrong: since 2026-09-03 npm accepts several trusted-publisher configs per package — a
  fallback, nothing relies on it.
- **Order is the atomicity.** `decide-next` → `next-prebuilds` → `publish-next` (the sweep). The sweep
  is the only thing that moves `next` on `@gjsify/cli`, and it `needs` the dedicated legs, so `next`
  never names a CLI whose runtimes are missing. Chosen over moving the dist-tag last because that
  needs `npm dist-tag add`, which Trusted Publishing OIDC is not known to cover (a token). Cost: a
  red leg leaves orphan `-next.N` runtimes, inert since no dist-tag points at them; the channel stays
  on yesterday's build and the night is retried by `gh run rerun` (same version,
  `--tolerate-republish`).
- **The legs cannot install the next-version CLI** (it is published by the sweep, after them), so
  with `cli_dist_tag: latest` `bootstrap-published-cli.mjs` installs `@gjsify/cli@latest` — the last
  release only has to know how to `publish` a directory.
- **Version rewrite.** The packages are not workspace members, so `next-channel-version.mjs
  --dedicated-only` rewrites them per leg checkout: same version and `gitHead` as the sweep (same root
  version, run number, `$GITHUB_SHA`), plus the literal pins between them (`napi` → its three
  platform children, `gi-runtime-android-gtk|tls` → `gi-runtime-android`). `--check` grades both
  halves on every PR through `audit-runtimes.yml`.
- **Not touched:** the release asset half, the cross-platform probe (release only) and the
  `verify-release-closure` job; its `needs` is now `[publish, prebuilds]`.
- **Runner cost (ESTIMATE).** Summed job durations of the dedicated jobs in the complete runs
  48251697045 and 47578568568 (`main` dispatches, 2026-12-05/09, `gh api .../jobs`): ~6,200–6,800
  job-seconds, i.e. ~105–115 runner-minutes per publishing night, of which ~35 are macOS
  (~2,100 s) and ~27 Windows. Wall clock is bounded by the longest chain, a macOS GTK bundle after its
  prebuild (~15–20 min), and the sweep (~35 min) now starts after it. No `release`-event run of the
  v0.64.x cuts was available to read (v0.64.68 ran as a dispatch and its two macOS GTK legs failed,
  so it is not a basis); the figure is a measurement of the same jobs, not of a `next` run.

## Alternatives rejected

- **A separate `next.yml` workflow.** Clean, and it cannot publish: ~218 Trusted Publishers are
  registered against `release.yml` by filename, and re-registering them is manual work per package
  with no API worth trusting for it. Concurrency would also stop being shared with the release.
- **`push: branches: [main]` as the trigger.** Fails the `pr-trigger-parity` conformance rule,
  which requires matching `pull_request` coverage for any push-to-main trigger — and a job that
  mints an npm publish token structurally cannot run on a pull request. The PR-side half that rule
  asks for exists in the shape it can have: `next-channel-version.mjs --check` in
  `audit-runtimes.yml` grades the rewritability of the tree on every PR. `schedule` +
  `workflow_dispatch` is outside that rule's scope, which is one reason the nightly can exist at
  all.
- **`workflow_run` on a green `GJS` run of `main`** — what shipped first, and was reworked before
  merge. It is a merge hook, not a cadence: ~35 min of runner time per merge for a freshness
  nobody asked for in minutes, and it is what put a pending `next` run in the release's
  concurrency group. Two of its properties were genuinely free and had to be rebuilt by hand in
  `decide-next-publish.mjs`: the event only fires on a green CI run, and the shared group held
  `next` back while a release ran. The third, "something was merged", is now a registry question
  (`gitHead` on the live `next`) rather than a `HEAD~1` diff, because a nightly spans any number
  of merges.
- **Two UTC crons plus a `TZ=Europe/Berlin date +%H` guard in the job**, the usual way to pin a
  schedule to a wall clock. `timezone` is supported on `on.schedule`, so the guard would only move
  GitHub's DST arithmetic into a shell condition that publishes twice on one switch day and not at
  all on the other.
- **Commit the prerelease version to `main`.** Would put a `-next.N` version in git history on
  every merge, make every PR conflict on 218 manifests, and feed `release-it` a version it would
  have to reason about.
- **Publish only the affected packages.** Half the runtime, and an uninstallable closure: exact
  pins to sibling versions that were never published.
- **Caret pins inside the channel, as on `latest`.** Lets `^0.63.1-next.42` resolve the stable
  `0.63.1` and hands the consumer a mixed closure that no CI leg has ever tested.
- **A sliding `0.0.0-next.<sha>` version.** Unordered by semver, so an app cannot express "at
  least this one", and `gjsify upgrade` has nothing to compare.
- **One shared concurrency group with the release.** GitHub keeps one *pending* run per group and
  cancels the older one, so a queued `next` run would evict a queued `only=` recovery run — the
  thing `docs/publishing.md` says to batch rather than lose.

## Implementation

`scripts/next-channel-version.mjs` (derivation + rewrite, `--check` / `--write` / `--json` /
`--github-output`), the `workflow_run` trigger, the concurrency expression, the two
`github.event_name != 'workflow_run'` guards and the `publish-next` job in
`.github/workflows/release.yml`, the root `npm:publish:next` script beside `npm:publish:prebuilt`,
the PR-side `--check` step in `.github/workflows/audit-runtimes.yml`, and `isDistTagSpec` in
`packages/infra/cli/src/commands/upgrade.ts` so `gjsify upgrade` leaves a dist-tag spec alone
instead of overwriting it with a version range.
