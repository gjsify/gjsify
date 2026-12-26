// Suite directory → WHY it is deliberately absent from `package.json#scripts.test:e2e`.
//
// `scripts/e2e-suites.mjs`'s `listE2eSuites()` DISCOVERS suites from `tests/e2e/*/` rather
// than globbing them all into `test:e2e` unconditionally — a suite can need setup the
// shared batch does not do — and this ledger is what keeps that exclusion from being
// silent: 12 of 112 suites once ran nowhere, eleven by oversight, among them
// `release-bundle-gate`, written to cover the gate that let v0.28.0 publish half its
// packages and named by no script at all. A suite that instead needs to run ALONE rather
// than be excluded entirely belongs in the sibling ledger, `scripts/e2e-serial-suites.mjs`.
//
// Enforced by `scripts/check-e2e-suite-coverage.mjs` (see its header); same shape as
// `scripts/manifest-conformance/unchecked-fields.mjs` and the retired `PREBUILD_GIR_GAPS` — an honest
// "not covered" must be available, a silent one must not.
//
// The reason must say what the suite NEEDS that `test:e2e` does not provide — not that
// it is slow, and not that it fails. A failing suite is a finding, not an exemption.

/** @type {Record<string, string>} */
export const E2E_UNLISTED_SUITES = {
    'devtools-export': [
        'Needs a session-bus environment in which an Adwaita GApplication completes startup and',
        'KEEPS its well-known name. The containerised runner does not provide one. This suite had',
        'never run in CI before being listed, and its first run there measured: `APP_ON_BUS=yes`',
        '(the app DID own org.example.reprotest), then `INSTALL_RETURNED=null` and `EXPORT_LOG=no`',
        '(devtools never installed), then `ServiceUnknown` for every later call — with',
        '`org.freedesktop.portal.Desktop` activating in between and `xdg-desktop-portal` failing on',
        '"Document portal fuse mount point unknown". It passes on a normal desktop session.',
        'WHY the name is lost in the container is NOT yet understood, so this entry records a',
        'measured environmental dependency together with an OPEN QUESTION — it is not a settled',
        'exemption, and the right fix is a precondition in the suite’s own SKIP gate so it skips',
        'there and still runs where it can. Tracked in status/open-todos/README.md.',
    ].join(' '),
    'peer-relay': [
        'Needs Podman: the relay and nginx run as containers, and the suite restarts them and lets',
        'nginx cut silent connections. The `e2e` job itself runs in a container without Podman, so',
        'there the suite would only skip. It runs in `relay-image.yml` instead, on every PR that',
        'touches the relay and before an image is published, with `GJSIFY_E2E_REQUIRE=peer-relay`.',
    ].join(' '),
    'react-native-devtools': [
        'Needs a DISPLAY as well as a session bus. The suite asserts that the application window',
        'is MAPPED and that `Screenshot` returns real PNG bytes, and a GTK window cannot map',
        'without a display — so its own SKIP gate checks for one, which under `test:e2e` (no',
        'display, no bus) would make it SILENT rather than red. A suite that reports nothing is',
        'the state this ledger exists to keep visible, so listing it there would buy exactly the',
        'wrong thing. IT RUNS INSTEAD in main.yml’s `e2e` job (shard 1), under `xvfb-run` with',
        'the env the `examples` job puts around the showcase smoke launch — and its own',
        'per-vector `dbus-run-session` rather than one around the step — with',
        '`GJSIFY_E2E_REQUIRE=react-native-devtools` — so a container missing any one of its',
        'preconditions FAILS naming the one it lacks instead of going quiet (#1550). The `e2e`',
        'job is the right host rather than `examples` because of the TRIGGER: `examples` is gated',
        'on `@gjsify/example-*` being in the closure, so a change confined to',
        '`packages/framework/react-native/**` would skip it — the suite would be silent for',
        'exactly the PRs it exists to catch. A SCRIPT_COUPLINGS entry in `affected-classify.ts`',
        'turns the e2e tier on for that path, the same shape `.githooks/**` already needed.',
        'What this buys is real: `runApplication` holds THREE lines no unit test can reach, each',
        'observable only by running the loop — `registerBuiltinWidgets()`, the option passthrough',
        'and `provideWindowChrome()`. The last is measured: deleting it plus its now-dead import',
        'leaves oxfmt, oxlint, tsc and all `@gjsify/react-native` assertions green — #1540’s ten',
        'window-chrome vectors included, because router.spec.ts composes the shell itself — while',
        'the shipping application draws two header bars. Measured GREEN on a desktop session:',
        '3 vectors, 3 passing, 0 skipped, with the switch on.',
    ].join(' '),
    'terminal-native': [
        'Needs its own `gjsify run build` first: the suite drives a probe binary that only',
        'exists after the terminal-native prebuild is staged, and `test:e2e` does not build',
        'per-suite fixtures. Running it in the shared batch fails on a missing probe rather',
        'than on anything about the code. Covered instead by the package’s own build +',
        '`prebuilds.yml`; listing it here would need `test:e2e` to grow a per-suite build step.',
    ].join(' '),
};
