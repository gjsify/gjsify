# ADR 0018 — The OS axis is a declared, checked claim; three platforms are the target

- **Status:** Accepted (2026-08-06) — superseding Proposed (2026-08-05)
- **Scope:** `package.json#gjsify.os` (new), `gjsify.platforms` (unchanged), `@gjsify/manifest-conformance` (new `os-axis` rule), AGENTS.md § Runtime & platform model + § Strategy ("Opportunistic, not driven"), CI leg coverage per OS

## Context

Linux, macOS and Windows are now an explicit project goal, not an aspiration. The
runtime & platform model already names four orthogonal axes and insists that
**no declaration exists without a machine check**. The OS axis is the one that
does not hold up to that rule, and the gap is not where it looks.

Measured on `main` at 2026-08-05, over the 190 manifests under `packages/*/*`:

| | count |
|---|---|
| declare `gjsify.runtimes` (runtime axis) | 106 |
| declare `gjsify.platforms` (OS axis) | 74 |
| branch on the OS in their own `src/**` | 16 |
| **of those 16: declare no OS axis at all** | **10** |

The ten: `cli`, `fs`, `os`, `process`, `child_process`, `util`, `utils`,
`node-globals`, `web-globals`, `rolldown-plugin-gjsify`.

So the axis is declared almost exclusively by packages that ship a **binary**
(60 of the 74 are the per-target packages ADR 0017 generates), and it is absent
from nearly every package that makes an OS **decision** — including
`@gjsify/cli`, the one package that writes `PATH` / `DYLD_LIBRARY_PATH` /
`LD_LIBRARY_PATH` per host and generates the launcher every other package is
started through.

`gjsify.platforms` cannot close this. It answers a different question by design
("I promise a prebuilt artifact for these `<os>-<arch>` targets", checked by
opening the binary), and a package with no native build has nothing to declare in
it. Nor can the runtime axis: it is blind to operating systems on purpose, and
that blindness is already documented as measured — the whole native-bridge set
stayed Linux-only while the project described itself as platform-independent.

The cost of the gap is not hypothetical. Four defects found in a single day of
running the published 0.28.0 on the Windows and macOS test VMs, none of which
any existing check could have surfaced, because every one lives in code that
branches on the OS while declaring nothing about it:

| | defect | mechanism |
|---|---|---|
| 1 | the shipped `loaders.cache` lists gdk-pixbuf loaders by **relative** path | a relative entry resolves against the package install dir, not `GDK_PIXBUF_MODULEDIR`; `Pixbuf.get_formats()` still reports `svg` because it reads the cache TEXT, so only a real decode is a signal |
| 2 | the win32 bundle needs the MSVC redistributable | undeclared prerequisite; surfaces as a bare `ERR_DLOPEN_FAILED` on a `.node` that is present, with no diagnostic naming the missing dependency |
| 3 | the darwin addon links **absolute Homebrew install names** | two GObject type registries in one process ⇒ every cross-boundary type check fails (`GDK_IS_PIXBUF` assertion, boxed struct typed as `GIRepository`) |
| 4 | `Adw.init()` dies with `0xC0000005` on win32 | only reproducible outside an interactive console session — which is also what a GitHub Windows runner is |

Defect 3 is the sharpest illustration: the release gate that was supposed to
cover it counted `iconFiles: 860` and `verified icons: 863` — **file counts**,
which a bundle of unloadable binaries passes.

## Decision

1. **The target set is declared, and it names what verifies it.** `linux-x64`,
   `linux-arm64`, `darwin-x64`, `darwin-arm64`, `win32-x64`. Anything outside it
   (the QEMU-emulated `linux-{ppc64,s390x,riscv64}` legs) is *build-verified
   only* and says so — it is not part of the three-platform claim.
   *(Amended by [ADR 0161](0161-intel-macos-is-no-longer-a-target.md): `darwin-x64` left the set.)*

2. **New declaration `gjsify.os`** — per OS, what the package's CODE claims:

   ```jsonc
   "gjsify": {
     "os": { "linux": "supported", "darwin": "partial", "win32": "none" },
     "osNotes": { "darwin": "<why partial>", "win32": "<why none>" }
   }
   ```

   A value below `supported` REQUIRES a reason in `osNotes`. The reason is
   mandatory and printed on every run — the same shape as
   `gjsify.platformsUncommitted` and the `unchecked-fields` ledger, and for the
   same purpose: an honest "not supported here" is available, a silent gap is
   not.

3. **The declaration is required exactly where it is NOT derivable.** For a
   package with no OS-conditional code and no native dependency, OS support
   derives to all three and authoring it would restate a derivable fact — which
   the status/conformance rules already forbid. For a package that branches on
   the OS, the claim carries real information no derivation can produce: nothing
   in `if (process.platform === 'win32') …` says whether that branch is correct
   or a stub. So the candidate set is DERIVED and the declaration is demanded
   only for its members.

4. **New conformance rule `os-axis`** (in `@gjsify/manifest-conformance`, hence
   selected by `audit-runtimes --check` on every PR, no install, no build). It
   fails on: a package whose own source makes an OS decision and declares no
   `gjsify.os`; a non-`supported` value with no `osNotes` reason; a key naming an
   OS outside the target set; and — the direction that keeps the ledger honest —
   an `osNotes` entry for an OS declared `supported`.

5. **A declared OS needs a CI leg that exercises CAPABILITY, not just build.**
   State the current asymmetry rather than implying parity: the macOS leg is off
   on PRs (10× billing, `ci:macos` opts in), and Windows appears only in
   `cli-cross-platform.yml`, which diagnoses a *published* CLI and therefore
   structurally cannot gate PR code. Consequence, to be written where it can be
   read: **the OS axis is verified on `main` and the nightly, not on every PR.**

   > **The second sentence is SUPERSEDED** — see *§ 5 re-measured* below. The
   > capability requirement stands; the PR asymmetry was a cost judgement whose
   > premises were re-measured on 2026-08-16 and did not hold for this
   > repository. Both suite workflows now run on `pull_request`.

## Consequences

- The ten packages above must each answer for three operating systems, once, in
  review. That is the point: `@gjsify/fs` branching on the OS while claiming
  nothing is how a win32 path bug reaches a user through a green pipeline.
- A new package pays nothing unless it makes an OS decision.
- `gjsify.platforms` keeps its meaning untouched; the two axes stay separate and
  neither may answer the other's question. A package can legitimately declare
  `os.win32: "supported"` with no win32 entry in `platforms` (pure TS), and the
  reverse is a contradiction the rule should eventually catch.
- The three local test machines (win11 VM = win32-x64, macOS Sequoia VM =
  darwin-**x64**, OnePlus 6T/postmarketOS = the only native linux-arm64) are the
  only place a contaminated-host failure mode is observable at all — CI's legs
  are named "no brew GTK" / "no gvsbuild", so a host with a system GTK is
  structurally outside what CI can see. They are part of the verification story,
  not a convenience.

## Implementation

1. Add the rule + the field to the conformance registry (`field-coverage`
   derives the `gjsify.*` key set and fails on any key no rule claims, so the
   field cannot land without the check).
2. Backfill the sixteen OS-deciding packages, reasons included; every
   non-`supported` value gets a `status/open-todos/README.md` entry naming the port.
3. Record the four defects above as the regression set — each becomes a test at
   the layer that can see it: a real pixbuf **decode** (not `get_formats()`), an
   import-closure check for the win32 dependency, a `dlopen` with the loader
   env unset for the darwin install names, and a non-interactive-session run for
   `Adw.init`.
4. Update AGENTS.md § Strategy: "Opportunistic, not driven" describes the
   RUNTIME axis and must not be read as covering the OS axis, which is now
   driven.

## Amendments made on acceptance

Two narrowings the implementation forced, both recorded because the ADR's own
measurement would otherwise read as the rule's contract:

1. **The candidate set is SHIPPING source, not `src/**`.** The sixteen above were
   counted over `src/**`, which includes `*.spec.ts`. A spec that branches on the
   OS is claiming something about the TEST, and the sanctioned instrument there
   is already `it.failing(name, fn, reason, { when })` — which runs the assertion,
   tolerates the failure on one OS, and fails the day it starts passing. A
   package-level support claim demanded because a test file knows what OS it is
   on would sit where nothing can keep it true, and would drift from the `when`
   predicate that actually holds. Measured on implementation: excluding test
   sources moves `@gjsify/fs`, `@gjsify/node-globals` and `@gjsify/web-globals`
   out of the set — each a package whose OS knowledge lives entirely in specs.
   The candidate set is therefore **nine**, not ten.

2. **Payload a package ships but did not author is skipped.**
   `@gjsify/create-gjsify` ships `dist-templates/{cli,gtk-minimal}`, both of
   which read `process.platform`. That is the GENERATED app's OS decision; the
   scaffolding tool cannot answer for it.

And one thing the ADR left open, decided: **the rule DETECTS an OS decision in
any spelling rather than mandating a single helper.** `@gjsify/devtools` asks
`GLib.DIR_SEPARATOR === 92` specifically so a GJS-only package does not pull a
Node polyfill in to answer "which OS", and `packages/infra/cli`'s
`platform-check.ts` documents a purity philosophy where every decision function
takes the host triple as a PARAMETER rather than reading it ambiently. Both are
right where they are. What the implementation DID unify is the accidental
duplication — nine ad-hoc spellings including `const IS_WIN32 = platform ===
'win32'` copied byte-identical into six `@gjsify/fs` spec files — behind
`@gjsify/utils/core`'s `host-os` module.

## Defect 4 re-measured — `Adw.init()` does not fault where the runtime is present

> **Superseded in part on 2026-09-30.** The run below is accurate and its conclusion
> is not: defect 4 is NOT a duplicate of defect 2, and the session this section
> calls interactive was read wrongly. See
> [Amendment — defect 4 is an upstream GDK/Win32 NULL dereference](#amendment-2026-09-30--defect-4-is-an-upstream-gdkwin32-null-dereference)
> below, and the open TODO `status/open-todos/windows.md`.

Recorded here because the Context table above uses it as one of the four
motivating defects, and the ADR must not keep citing a finding its own
implementation contradicted.

#997 states the decisive test itself: *"whether this is downstream of (1) — a
partially-loaded MSVC-ABI stack can fault at first real use rather than at load.
If a machine WITH the redistributable does not crash, (1) is the whole story and
this is a duplicate."*

Run on the win11-gjsify VM (Windows 11 Pro 25H2, Node 24.18.1), with the
published `@gjsify/node-gi` 0.30.0 prebuild plus
`@gjsify/gtk-runtime-win32-x64` (78 MB), on a host where the new
`checkMsvcRuntime()` reports the Visual C++ runtime PRESENT:

```
requireGi('GLib','2.0')  ok        GLib 2.88.1
requireGi('Gtk','4.0')   ok        Gtk.init()  returned
requireGi('Adw','1')     ok        Adw.init()  returned      exit 0
```

**No access violation** — on that host, in that session. The conclusion drawn
from it at the time, that defect 4 is a duplicate of defect 2, is **retracted**:
see the amendment below.

Precision about the session, because the original report turned on it ("only
reproducible outside an interactive console session — which is also what a
GitHub Windows runner is"): the probe ran **non-interactively**, with
`process.stdout.isTTY` and `process.stdin.isTTY` both `false` and stdin on the
null device, which is the condition that report named. It was recorded here as
having run in the INTERACTIVE user session on the strength of
`SESSIONNAME=Console` — **and that reading does not survive re-measurement.** On
the same VM on 2026-09-30, a shell reached over `ssh` reports `SESSIONNAME`
UNSET and a process window station named `Service-0x0-<luid>$`: Win32-OpenSSH
logs in as a service, so an SSH shell IS the session-0 context this section
called untested. Whatever produced `SESSIONNAME=Console` was therefore not an
SSH shell — the variable is set by the interactive logon, and a probe that saw
it ran somewhere else. The gap this paragraph described as narrower than the
issue was in fact open, and the amendment closes it.

## Amendment (2026-09-30) — defect 4 is an upstream GDK/Win32 NULL dereference

Re-measured on the same VM with published `@gjsify/node-gi` 0.52.0 +
`@gjsify/gtk-runtime-win32-x64` 0.52.0 (GTK 4.22.4, libadwaita 1.9.1), VC++
redistributable present. `Adw.init()` takes an `0xC0000005` 4 runs out of 4 in
an `ssh` shell and under a `schtasks` S4U task — both on a per-logon
`Service-0x0-<luid>$` window station — and exits 0 as `SYSTEM`
(`Service-0x0-3e7$`) and in an interactive `WinSta0` session.

`cdb` puts the faulting frame inside GTK, below `gtk_settings_get_for_display`,
and the cause is a single unguarded pointer chase in
`gdk_win32_display_get_setting()`'s `gtk-im-module` branch
(`gdk/win32/gdkwin32misc.c:393`): `notification_sink` is NULL because
`CoCreateInstance(CLSID_TF_ThreadMgr)` returns `E_FAIL` on a service window
station — measured directly, `S_OK` under SYSTEM on the same machine. A GTK
regression since 4.17.0 (`28aacf3db4`). `GDK_DEBUG=default-settings` avoids it.

Three consequences for THIS ADR, which is why the amendment lives here:

- **Defect 4 was never a duplicate.** Defects 2 and 4 share a symptom class
  (`0xC0000005` at first real use) and nothing else; the MSVC prerequisite is
  one bug and this is another, in a dependency, on an axis value the pipeline
  had no leg for.
- **The OS axis is not the whole discriminator — the SESSION is a second one.**
  A `windows-latest` runner and a Windows service are the same OS, the same
  runtime and the same bundle, and one of them cannot run GTK at all. §5's
  "capability, not a platform name" applies one level finer than the ADR stated.
- **A capability probe has to reach the capability.** The 0.30.0 run above
  stopped at "`Adw.init()` returned" in a session where GTK works, exactly as
  the `Gtk.init_check()`-only probe it was written to improve on stopped short
  of `present()`. Both reported health from a call that cannot see the defect.

## darwin re-measured — the axis found its own four, and one of them was ADR-shaped

Recorded here for the same reason the win32 amendment above is: the Context
table motivates the whole decision with four defects found by hand, and a
reader is entitled to know what the CHECKED axis then found once a leg existed.

Measured on the darwin-x64 VM (macOS 15.7.8, gjs 1.88.1, Node 24.18.1) and on
the arm64 runner, at a commit every existing check called green:

| | defect | why no Linux job could see it |
|---|---|---|
| 1 | `@gjsify/child_process` — the WHOLE suite: `spawnSync` returned `status: null`, `pid: 0`, empty stdout | the specs spawn `process.execPath`, and `@gjsify/process` returned `imports.system.programInvocationName` — the SCRIPT. Under native Node `execPath` is the interpreter, so the assumption is invisible on the leg that proves the test |
| 2 | `@gjsify/process` — `pid`, `ppid` and `memoryUsage().rss` all `0` | three inline `/proc/self/*` reads with no fallback. procfs cannot be absent on Linux |
| 3 | `@gjsify/os` — `cpu.times.user` `undefined` where Node guarantees a number | a `times` getter that warned once per core and returned `{}` |
| 4 | `@gjsify/net` — `isIP('01.02.03.04')` answered `4`, Node answers `0` | it delegated to `Gio.InetAddress`, i.e. the host's `inet_pton(3)`: BSD accepts leading zeros, glibc rejects them, so the literal cannot fail on Linux |

Three of the four are the exact failure mode §5 predicts — an answer a
single-OS pipeline STRUCTURALLY cannot get wrong. The fourth is sharper than
that and is the one worth generalising: **the OS axis and the runtime axis can
hide each other's defects.** Defect 1 was introduced by a change that made the
win32 leg correct, and it broke every GJS host on every operating system; it
took a darwin GJS run to see it, because the Windows leg has no GJS host and
the Linux leg had no reason to re-run that file. A per-OS leg is not enough on
its own — the leg has to run every RUNTIME that OS supports, which is why the
macOS one runs `test:node` and `test:gjs` and the Windows one says plainly that
it cannot.

Two consequences the ADR did not state and now does:

- **A capability, not a platform name, is what a reader should key on.** Defect
  2's fix dispatches on "is `/proc/self/status` readable", never on
  `hostOs() === 'linux'` — a Linux container with procfs masked is a real host
  and a darwin host will never gain procfs. The OS name is a proxy; the
  capability is the thing. `@gjsify/v8`'s heap reader had already been written
  this way, which is why it was the one package that answered correctly on
  macOS.
- **`gjsify.os` claims move DOWN as often as up.** `@gjsify/os` and
  `@gjsify/child_process` are now `darwin: "partial"`, not because anything
  regressed but because a leg finally measured what the code does (all-zero cpu
  times; `detached` degrading without `setsid(1)`). A first real run of an axis
  should be expected to lower claims, and an axis whose claims only ever rise is
  not being exercised.

## § 5 re-measured — the asymmetry cost more than the runners it saved

Decision 5 was two claims, not one. The first — *a declared OS needs a CI leg
that exercises CAPABILITY* — held, and produced `windows-suites.yml` and
`macos-suites.yml`. The second — *the OS axis is verified on `main` and the
nightly, not on every PR* — was a cost judgement, and re-measuring it on
2026-08-16 found every premise it rested on to be false HERE:

- **The multipliers are on billed minutes, and there are none.** 2x Windows and
  10x macOS are real, and they apply to a private repository's Actions bill.
  `gjsify/gjsify` is public and both legs use standard images
  (`windows-latest`, `macos-latest`, `macos-15-intel`).
- **The runner pool was already in use on PRs.** `node-gi.yml` reaches pull
  requests under a `paths-ignore` deny-list and spawns its Windows and macOS
  jobs on any of them its `scope` job selects. The two suite workflows were
  declining a runner class their own PRs already occupied. This is a COST
  premise and nothing else: `scope` narrows that matrix to node-gi's own
  sources, so those legs are not every-PR coverage of anything — between two
  touches of `packages/node-gi/**` the Windows state there is UNKNOWN, not
  green, and `status/open-todos/README.md` carries the afternoon that cost.
- **Neither leg is the critical path.** A successful run of either finishes well
  inside `main.yml`'s, so offering them on a PR does not lengthen the wait.
- **The `pull_request` trigger the ADR credited was not coverage.** Both were
  path-filtered onto their own workflow file — a filter satisfiable only by
  editing the filter. In the `on:` block they read as PR-covered; in a PR's check
  list they were simply absent, which is indistinguishable from a check that
  passed.

The bill came due as red `main` pushes, repeatedly, each on a commit already
merged. The clearest instance: #1209 changed the CLI's install classifier,
showed "all checks passed" with no Windows package suite among those checks,
merged, and left `windows-suites.yml` red across eight further merges until
#1217 corrected `classifyInstall`'s answer for the target platform. The defect
was on the win32 leg, in a suite this ADR created to catch exactly that, and the
PR that introduced it could not have seen it.

**Decision 5's second half is superseded: both legs run on `pull_request`, with
no path filter** (the run ends in a whole-tree conformance audit, and filtering a
job that contains a whole-tree check is a measured way to be green while `main`
goes red — #1183). They remain ADVISORY, which was always a separate question:
`main` carries exactly three required checks and a fourth is a governance
decision with its own trap. Advisory means the merge button does not wait for
them; it never meant the PR should not be told.

Held by `pr-trigger-parity` (`scripts/manifest-conformance/rules/`), which fails
any workflow whose `pull_request` filter is narrower than its `push`-to-`main`
one. The rule was written against this tree and found exactly these two.

What is genuinely scarce is macOS CONCURRENCY, not macOS minutes. If PR runs
begin queueing, the fallback is to narrow the macOS MATRIX on PRs (arm64 only,
both architectures on `main` and the nightly) — not to withdraw the leg from PRs
again, which is the arrangement that produced the four darwin defects above.

## Do not

- **Do not answer an OS question with the runtime axis.** It is blind to
  operating systems by design, and that blindness is measured, not theoretical.
- **Do not withhold a leg from PRs on a cost premise nobody re-measured.** The
  asymmetry in § 5 was reasoned, written down, and wrong about this repository
  from the day it was accepted. A cost control is a claim about numbers, and a
  claim about numbers has a shelf life.
- **Do not let a file count stand in for a load.** Defect 3 passed a gate that
  counted 863 icons; the artifacts were unloadable. Every OS gate ends in an
  operation the OS actually performs — a decode, a `dlopen`, an `init`.
- **Do not declare an OS whose only evidence is that the build succeeded.**
  Cross-compiling proves a compiler ran. `linux-{ppc64,s390x,riscv64}` are
  build-verified and named as such precisely so the five real targets keep
  meaning something.
