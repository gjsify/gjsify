// Node-side test entry for @gjsify/cli.
// Built once via `gjsify build src/test.mts --app node --outfile dist/test.node.mjs`,
// run via `node dist/test.node.mjs`.

import { run } from '@gjsify/unit';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import bundlerPickSuite from './bundler-pick.spec.js';
import reflectionTransformOrderSuite from './reflection-transform-order.spec.js';
import cliFailSuite from './cli-fail.spec.js';
import onboardSuite from './commands/onboard.spec.js';
import channelSuite from './utils/channel.spec.js';
import pricingSuite from './utils/pricing.spec.js';
import profileSuite from './utils/profile.spec.js';
import develIconSuite from './utils/ship/devel-icon.spec.js';
import developSuite from './utils/ship/develop.spec.js';
import cliExitSuite from './utils/cli-exit.spec.js';
import shipPlanSuite from './utils/ship/plan.spec.js';
import shipChangelogSuite from './utils/ship/changelog.spec.js';
import shipLayoutSuite from './utils/ship/layout.spec.js';
import shipPayloadSuite from './utils/ship/payload.spec.js';
import shipLauncherSuite from './utils/ship/launcher.spec.js';
import shipPeLauncherSuite from './utils/ship/pe-launcher.spec.js';
import shipIconsSuite from './utils/ship/icons.spec.js';
import androidIconsSuite from './utils/ship/android-icons.spec.js';
import shipIcoSuite from './utils/ship/ico.spec.js';
import shipIcnsSuite from './utils/ship/icns.spec.js';
import shipSettingsSuite from './utils/ship/settings.spec.js';
import appMetadataSuite from './utils/app-metadata.spec.js';
import shipEntryInterpreterSuite from './utils/ship/entry-interpreter.spec.js';
import shipLocalesSuite from './utils/ship/discover-locales.spec.js';
import shipFontsSuite from './utils/ship/discover-fonts.spec.js';
import msgfmtMergeSuite from './utils/msgfmt-merge.spec.js';
import shipTypelibsSuite from './utils/ship/discover-typelibs.spec.js';
import shipExtraFilesSuite from './utils/ship/discover-extra-files.spec.js';
import shipBundleDiscoverySuite from './utils/ship/discover-bundle.spec.js';
import base64Suite from './utils/base64.spec.js';
import hangWatchdogSuite from './utils/hang-watchdog.spec.js';
import shipMimeSuite from './utils/ship/mime.spec.js';
import shipLicenseSuite from './utils/ship/discover-license.spec.js';
import shipDependsSuite from './utils/ship/depends.spec.js';
import shipNodeRuntimeSuite from './utils/ship/node-runtime.spec.js';
import shipAppRuntimeSuite from './utils/ship/app-runtime.spec.js';
import shipNodeModulesSuite from './utils/ship/node-modules.spec.js';
import shipGtkRuntimeAcquireSuite from './utils/ship/gtk-runtime-acquire.spec.js';
import shipFlatpakSuite from './utils/ship/flatpak.spec.js';
import shipDmgSuite from './utils/ship/dmg.spec.js';
import shipReleaseRecordSuite from './utils/ship/release-record.spec.js';
import shipAppImageSuite from './utils/ship/appimage.spec.js';
import shipSnapSuite from './utils/ship/snap.spec.js';
import snapStoreSuite from './utils/snap/store.spec.js';
import installProvenanceSuite from './utils/install-provenance.spec.js';
import shipPlistSuite from './utils/ship/plist.spec.js';
import shipMsiSuite from './utils/ship/msi.spec.js';
import shipArchivesSuite from './utils/ship/archives.spec.js';
import shipHandMetainfoSuite from './utils/ship/hand-metainfo.spec.js';
import shipPackersSuite from './utils/ship/packers.spec.js';
import shipApkSuite from './utils/ship/apk.spec.js';
import shipTarballSuite from './utils/ship/tarball.spec.js';
import shipFlatparkSuite from './utils/ship/flatpark.spec.js';
import shipSigningSuite from './utils/ship/signing.spec.js';
import shipNestedBundlesSuite from './utils/ship/nested-bundles.spec.js';
import installProjectEngineSuite from './commands/install-project-engine.spec.js';
import installSkewSuite from './commands/install-skew.spec.js';
import giRuntimePathsBannerSuite from './gi-runtime-paths-banner.spec.js';
import processStubBannerSuite from './process-stub-banner.spec.js';
import barrelsGenerateSuite from './barrels-generate.spec.js';
import npmOidcSuite from './npm-oidc.spec.js';
import publishDiagnoseSuite from './publish-diagnose.spec.js';
import publishReadbackSuite from './publish-readback.spec.js';
import publishStatusSuite from './publish-status.spec.js';
import publishHoldSuite from './publish-hold.spec.js';
import packEmptyPrebuildSuite from './pack-empty-prebuild.spec.js';
import transientRetrySuite from './transient-retry.spec.js';
import publishHeadersSuite from './utils/publish-headers.spec.js';
import cliRuntimeClosureSuite from './utils/cli-runtime-closure.spec.js';
import whoamiCommandSuite from './whoami-command.spec.js';
import releaseNotesSuite from './release-notes.spec.js';
import creditsSuite from './credits.spec.js';
import installBackendParseSpecSuite from './install-backend-parse-spec.spec.js';
import metainfoQualitySuite from './utils/metainfo-quality.spec.js';
import installTarballCacheSuite from './utils/install-tarball-cache.spec.js';
import installPackumentCacheSuite from './utils/install-packument-cache.spec.js';
import dirLinkSuite from './utils/dir-link.spec.js';
import devLinkSuite from './utils/dev-link.spec.js';
import resolveBinOnPathSuite from './utils/resolve-bin-on-path.spec.js';
import showcasePreflightSuite from './commands/showcase-preflight.spec.js';
import commandPositionalsSuite from './commands/positionals.spec.js';
import upgradeExactSuite from './commands/upgrade.spec.js';
import selfUpdateNextNoticeSuite from './commands/self-update-next-notice.spec.js';
import checkSystemDepsSuite from './utils/check-system-deps.spec.js';
import dlxCacheSuite from './utils/dlx-cache.spec.js';
import installCacheFsSuite from './utils/install-cache-fs.spec.js';
import installLockSuite from './utils/install-lock.spec.js';
import debugSshEnvSuite from './commands/debug-ssh-env.spec.js';
import processTableSuite from './utils/process-table.spec.js';
import installBackendNativeWarnSuite from './utils/install-backend-native-warn.spec.js';
import installOptionalEdgesSuite from './utils/install-optional-edges.spec.js';
import installPeerEdgesSuite from './utils/install-peer-edges.spec.js';
import detectNativePackagesSuite from './utils/detect-native-packages.spec.js';
import giSearchPathSuite from './utils/gi-search-path.spec.js';
import systemGiSuite from './utils/system-gi.spec.js';
import giTypelibSuite from './utils/gi-typelib.spec.js';
import platformCheckSuite from './utils/platform-check.spec.js';
import binShimSuite from './utils/bin-shim.spec.js';
import gjsifyShimSuite from './utils/gjsify-shim.spec.js';
import binShimRuntimeOrderSuite from './bin-shim-runtime-order.spec.js';
import nodeVersionSuite from './utils/node-version.spec.js';
import authNpmrcSuite from './utils/auth-npmrc.spec.js';
import promptKeySuite from './utils/prompt.spec.js';
import inlineStaticReadsSuite from './inline-static-reads.spec.js';
import resolveNpmPackageSuite from './utils/resolve-npm-package.spec.js';
import oxcResolveSuite from './utils/oxc-resolve.spec.js';
import nativeSkipScanSuite from './utils/native-skip-scan.spec.js';
import gitignoreSuite from './utils/gitignore.spec.js';
import buildCacheSuite from './utils/build-cache.spec.js';
import packageInputsSuite from './utils/package-inputs.spec.js';
import bundleInputsSuite from './utils/bundle-inputs.spec.js';
import htmlEntrySuite from './utils/html-entry.spec.js';
// `@gjsify/rolldown-plugin-gjsify` has no test runner of its own; its
// `isRegisterSubpath` regression coverage lives here in the CLI's
// `test:node` harness because the CLI already declares the plugin as
// a dependency. The predicate itself is re-exported from the plugin's
// public API.
import autoGlobalsSuite from './auto-globals.spec.js';
import aliasPluginSuite from './alias-plugin.spec.js';
import napiNodeAddonSuite from './napi-node-addon.spec.js';
import nodeNativeExternalSuite from './node-native-external.spec.js';
import nodeGiExternalsSuite from './node-gi-externals.spec.js';
import nodeReverseRegistersSuite from './node-reverse-registers.spec.js';
import externalsPluginSuite from './externals-plugin.spec.js';
import affectedClassifierSuite from './affected-classifier.spec.js';
import runStdioSafeSuite from './run-stdio-safe.spec.js';
import runNodeResolveSuite from './run-node-resolve.spec.js';
import trustRegistrySuite from './utils/trust-registry.spec.js';
import npmOtpSuite from './utils/npm-otp.spec.js';
import npmOtpCacheSuite from './utils/npm-otp-cache.spec.js';
import onboardProbeSuite from './utils/onboard-probe.spec.js';
import onboardDiscoverySuite from './utils/onboard-discovery.spec.js';
import promptOutputSuite from './utils/prompt-output.spec.js';
import resolvePluginByNameSuite from './utils/resolve-plugin-by-name.spec.js';
import runtimeSuite from './runtime.spec.js';
import gjsEntryWrapperSuite from './gjs-entry-wrapper.spec.js';
import entryPointsSuite from './entry-points.spec.js';
import pkgJsonSuite from './utils/pkg-json.spec.js';
import rewriteNodeModulesSpecSuite from './rewrite-node-modules-spec.spec.js';
import buildArgsSuite from './build-args.spec.js';
import clearTargetsSuite from './utils/clear-targets.spec.js';
import copyTargetsSuite from './utils/copy-targets.spec.js';
import flathubManifestSuite from './flathub-manifest.spec.js';
import pinHintSuite from './pin-hint.spec.js';
import configSuite, { pricingDefineSuite } from './config.spec.js';
import libraryOutputSuite from './utils/library-output.spec.js';
import suggestSuite from './utils/suggest.spec.js';
import runtimesSuite from './utils/runtimes.spec.js';
import devPlanSuite from './utils/dev-plan.spec.js';
import watchLoopSuite from './utils/watch-loop.spec.js';
import webextSuite from './utils/webext/webext.spec.js';
import webextStoresSuite from './utils/webext/stores/stores.spec.js';
import webextChromeSuite from './utils/webext/stores/chrome.spec.js';
import webextEdgeSuite from './utils/webext/stores/edge.spec.js';
import webextAmoSuite from './utils/webext/stores/amo.spec.js';
import webextAmoListingSuite from './utils/webext/stores/amo-listing.spec.js';
import webextSubmitPollSuite from './utils/webext/stores/poll.spec.js';
import webextSubmitSuite from './utils/webext/submit.spec.js';
import runGjsSuite from './utils/run-gjs.spec.js';
import spawnSuite from './utils/spawn.spec.js';
import win32CommandSuite from './utils/win32-command.spec.js';
import envCommandSuite from './commands/env.spec.js';
import flatpakCheckSuite from './commands/flatpak/check.spec.js';
import execBinSuite from './utils/exec-bin.spec.js';
import binRebuildRegressionsSuite from './bin-rebuild-regressions.spec.js';
import gjsBundleGuardSuite from './utils/gjs-bundle-guard.spec.js';
import gjsSourceEscapeSuite from './utils/gjs-source-escape.spec.js';
import jsxConfigSuite from './utils/jsx-config.spec.js';
import nodeBundleGuardSuite from './utils/node-bundle-guard.spec.js';
import prunePrefixSuite from './utils/prune-prefix.spec.js';
import installExtraneousSuite from './utils/install-extraneous.spec.js';
import installFocusSuite from './utils/install-focus.spec.js';
import unresolvedWorkspaceImportSuite from './unresolved-workspace-import.spec.js';
import platformResolveSuite from './platform-resolve.spec.js';
import nativescriptLocaleSuite from './nativescript-locale.spec.js';
import nativescriptGettextAliasSuite from './nativescript-gettext-alias.spec.js';
import reactNativeAliasSuite from './react-native-alias.spec.js';
import reactNativeGateSuite from './react-native-gate.spec.js';
import doubleDashArgsSuite from './utils/double-dash-args.spec.js';
import foreachKeepGoingSuite from './utils/foreach-keep-going.spec.js';

// ---------------------------------------------------------------------------
// Capability-gated skips
// ---------------------------------------------------------------------------
//
// A few rows assert behaviour that needs something the HOST may not be able to
// do. They are not platform-specific tests and they are not broken — they
// simply cannot execute where the capability is absent, and failing there says
// nothing about the code.
//
// Measured on a win32 x64 VM: this suite ran 1703 tests with exactly these six
// failing, each for a machine reason. Left as failures they are six results a
// Windows contributor has to learn to ignore — which is how a real regression
// gets ignored along with them. As skips, with the reason printed and counted,
// the suite is green and the gap is stated rather than remembered.
//
// PROBED, NOT ASSUMED. `process.platform === 'win32'` is the wrong gate for the
// symlink rows: Windows CAN create file symlinks under Developer Mode or an
// elevated shell, and gating on the platform name would silently drop coverage
// on a host that has the capability. Ask the filesystem instead. Every probe
// below is satisfied on Linux and macOS, so CI skips nothing.

/** Can this host create a FILE symlink? Windows needs Developer Mode or elevation. */
function canCreateFileSymlink(): boolean {
    let dir: string | undefined;
    try {
        dir = mkdtempSync(join(tmpdir(), 'gjsify-symlink-probe-'));
        writeFileSync(join(dir, 'target'), '');
        symlinkSync(join(dir, 'target'), join(dir, 'link'));
        return true;
    } catch {
        return false;
    } finally {
        if (dir) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
}

/** Is a runnable `gjs` on PATH? No prebuilt libgjs exists for Windows at all. */
function hasGjs(): boolean {
    try {
        execFileSync('gjs', ['--version'], { stdio: 'ignore', timeout: 15000 });
        return true;
    } catch {
        return false;
    }
}

/**
 * Is a POSIX `sh` on PATH? Exactly one row needs one, and it needs a REAL one:
 * it asserts that `include-args` survives the unquoted `$INCLUDE_ARGS`
 * expansion in main.yml's `su … -c "… sh -c '…'"` nesting, which is a claim
 * about a Linux CI container that only a shell can answer.
 *
 * Note what this probe is NOT gated on. `process.platform === 'win32'` would be
 * wrong twice over: Git for Windows ships an `sh.exe` (so a Windows host may
 * well have one), and a minimal Linux container might not. It also has to be
 * `execFileSync` with `shell: false` — asking a shell whether a shell exists
 * answers a different question.
 */
function hasPosixShell(): boolean {
    try {
        execFileSync('sh', ['-c', 'exit 0'], { stdio: 'ignore', timeout: 15000 });
        return true;
    } catch {
        return false;
    }
}

/**
 * Is `git` on PATH? The one row that needs it exercises `gjsify affected` WITHOUT
 * `--changed-from-stdin`, i.e. the command's own `git diff`. That dependency is the
 * product's, not the test's — `affected` diffs two commits, and there is nothing to
 * diff without git — so the row is skipped where git is absent rather than the command
 * taught to work without it. The win32 leg is such a host on purpose: it strips every
 * `\Git\` entry from PATH. The rename behaviour it proves is git's, not the host's, and
 * the Linux and macOS legs still run it.
 */
function hasGit(): boolean {
    try {
        execFileSync('git', ['--version'], { stdio: 'ignore', timeout: 15000 });
        return true;
    } catch {
        return false;
    }
}

const skip: Record<string, string> = {};

if (!hasGit()) {
    skip['a pure MOVE out of a workspace still seeds that workspace (git diff --no-renames)'] =
        'no git on PATH — this row runs the command against a real scratch repository';
    skip['hides the override in a REAL `git worktree add` checkout'] =
        'no git on PATH — this row asks a real worktree what `git status` lists';
    // `gjsify credits` reads the history through git; these rows build a scratch repository.
    const credits = 'no git on PATH — this row reads the credits from a real scratch repository';
    for (const row of [
        'reads co-authors from a real commit, matching the trailer key case-insensitively',
        'merges identities through .mailmap, for authors and for trailers',
        'counts a commit once when someone is both author and co-author',
        'assigns translators to the languages a commit touched, from the Weblate trailers',
        'credits a squash commit to each person by their own single-language commits',
        'never lets an e-mail address into the output',
        'adds people without commits, excludes others, and fills supporters from the overrides only',
        'drops a person from some languages only, while explicit additions still win',
        '--check: a missing, outdated or unparsable file is stale, a current one is not',
        'refuses a shallow clone instead of reporting a truncated history',
    ]) {
        skip[row] = credits;
    }
}

if (!canCreateFileSymlink()) {
    const why = 'host cannot create file symlinks (Windows needs Developer Mode or elevation)';
    skip['copies a DANGLING link as-is instead of inventing a kind'] = why;
    skip['REFRESHES an existing `pkg` on the POSIX path'] = why;
    skip['still writes a relative symlink on POSIX'] = why;
    skip['follows a `.bin` symlink to its package'] = why;
}

if (!hasGjs()) {
    const why = 'no gjs on PATH — these spawn a real gjs child';
    skip['stdout contains only the child output — no banner'] = why;
    skip['positional extra args are forwarded to the gjs child'] = why;
}

if (!hasPosixShell()) {
    // The sibling row `github-actions include-args carries NO quoting` asserts
    // the same value as a STRING and runs everywhere, so what is lost here is
    // the word-splitting proof, not the coverage of the format itself.
    skip['include-args word-splits into exactly the argv CI intends'] =
        'no POSIX sh on PATH — this row expands the value in a real shell';
}

// `fs.chmod` on Windows only toggles the read-only flag — there is no mode to
// assert. This one IS a platform property, not a configurable capability.
if (process.platform === 'win32') {
    skip['writes the cache file with 0600 perms'] = 'no POSIX mode bits on this filesystem';
}

run(
    {
        bundlerPickSuite,
        reflectionTransformOrderSuite,
        cliFailSuite,
        onboardSuite,
        channelSuite,
        pricingSuite,
        profileSuite,
        develIconSuite,
        developSuite,
        cliExitSuite,
        shipPlanSuite,
        shipChangelogSuite,
        shipLayoutSuite,
        shipPayloadSuite,
        shipTypelibsSuite,
        shipExtraFilesSuite,
        shipBundleDiscoverySuite,
        shipLauncherSuite,
        shipPeLauncherSuite,
        shipIconsSuite,
        androidIconsSuite,
        shipIcoSuite,
        shipIcnsSuite,
        shipSettingsSuite,
        appMetadataSuite,
        shipEntryInterpreterSuite,
        shipLocalesSuite,
        shipFontsSuite,
        msgfmtMergeSuite,
        base64Suite,
        hangWatchdogSuite,
        shipMimeSuite,
        shipLicenseSuite,
        shipDependsSuite,
        shipNodeRuntimeSuite,
        shipAppRuntimeSuite,
        shipNodeModulesSuite,
        shipGtkRuntimeAcquireSuite,
        shipFlatpakSuite,
        shipDmgSuite,
        shipReleaseRecordSuite,
        shipAppImageSuite,
        shipSnapSuite,
        snapStoreSuite,
        shipPlistSuite,
        shipMsiSuite,
        installProvenanceSuite,
        shipArchivesSuite,
        shipHandMetainfoSuite,
        shipPackersSuite,
        shipApkSuite,
        shipTarballSuite,
        shipFlatparkSuite,
        shipSigningSuite,
        shipNestedBundlesSuite,
        installProjectEngineSuite,
        installSkewSuite,
        giRuntimePathsBannerSuite,
        processStubBannerSuite,
        barrelsGenerateSuite,
        npmOidcSuite,
        publishDiagnoseSuite,
        publishReadbackSuite,
        publishStatusSuite,
        publishHoldSuite,
        packEmptyPrebuildSuite,
        transientRetrySuite,
        publishHeadersSuite,
        cliRuntimeClosureSuite,
        whoamiCommandSuite,
        releaseNotesSuite,
        creditsSuite,
        installBackendParseSpecSuite,
        installTarballCacheSuite,
        installPackumentCacheSuite,
        authNpmrcSuite,
        promptKeySuite,
        dirLinkSuite,
        devLinkSuite,
        resolveBinOnPathSuite,
        showcasePreflightSuite,
        commandPositionalsSuite,
        upgradeExactSuite,
        selfUpdateNextNoticeSuite,
        checkSystemDepsSuite,
        dlxCacheSuite,
        installCacheFsSuite,
        installLockSuite,
        processTableSuite,
        debugSshEnvSuite,
        installBackendNativeWarnSuite,
        installOptionalEdgesSuite,
        installPeerEdgesSuite,
        detectNativePackagesSuite,
        giSearchPathSuite,
        systemGiSuite,
        giTypelibSuite,
        platformCheckSuite,
        binShimSuite,
        gjsifyShimSuite,
        binShimRuntimeOrderSuite,
        nodeVersionSuite,
        inlineStaticReadsSuite,
        resolveNpmPackageSuite,
        oxcResolveSuite,
        nativeSkipScanSuite,
        gitignoreSuite,
        buildCacheSuite,
        packageInputsSuite,
        bundleInputsSuite,
        htmlEntrySuite,
        autoGlobalsSuite,
        aliasPluginSuite,
        napiNodeAddonSuite,
        nodeNativeExternalSuite,
        nodeGiExternalsSuite,
        nodeReverseRegistersSuite,
        externalsPluginSuite,
        affectedClassifierSuite,
        runStdioSafeSuite,
        runNodeResolveSuite,
        trustRegistrySuite,
        npmOtpSuite,
        npmOtpCacheSuite,
        onboardProbeSuite,
        onboardDiscoverySuite,
        promptOutputSuite,
        resolvePluginByNameSuite,
        runtimeSuite,
        gjsEntryWrapperSuite,
        entryPointsSuite,
        pkgJsonSuite,
        rewriteNodeModulesSpecSuite,
        buildArgsSuite,
        clearTargetsSuite,
        copyTargetsSuite,
        flathubManifestSuite,
        pinHintSuite,
        configSuite,
        pricingDefineSuite,
        libraryOutputSuite,
        suggestSuite,
        runtimesSuite,
        devPlanSuite,
        watchLoopSuite,
        webextSuite,
        webextStoresSuite,
        webextChromeSuite,
        webextEdgeSuite,
        webextAmoSuite,
        webextAmoListingSuite,
        webextSubmitPollSuite,
        webextSubmitSuite,
        runGjsSuite,
        spawnSuite,
        win32CommandSuite,
        envCommandSuite,
        flatpakCheckSuite,
        execBinSuite,
        binRebuildRegressionsSuite,
        gjsBundleGuardSuite,
        gjsSourceEscapeSuite,
        jsxConfigSuite,
        nodeBundleGuardSuite,
        prunePrefixSuite,
        installExtraneousSuite,
        installFocusSuite,
        unresolvedWorkspaceImportSuite,
        platformResolveSuite,
        doubleDashArgsSuite,
        foreachKeepGoingSuite,
        nativescriptGettextAliasSuite,
        nativescriptLocaleSuite,
        reactNativeAliasSuite,
        reactNativeGateSuite,
        metainfoQualitySuite,
    },
    { skip },
);
