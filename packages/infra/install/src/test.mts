import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { run } from '@gjsify/unit';

import binShimSuite from './bin-shim.spec.js';
import detectNativePackagesSuite from './detect-native-packages.spec.js';
import installBackendNativeWarnSuite from './install-backend-native-warn.spec.js';
import installBackendParseSpecSuite from './install-backend-parse-spec.spec.js';
import installCacheFsSuite from './install-cache-fs.spec.js';
import installExtraneousSuite from './install-extraneous.spec.js';
import installLockSuite from './install-lock.spec.js';
import installOptionalEdgesSuite from './install-optional-edges.spec.js';
import installPackumentCacheSuite from './install-packument-cache.spec.js';
import installPathSuite from './install-path.spec.js';
import npmrcFilesSuite from './npmrc-files.spec.js';
import installPeerEdgesSuite from './install-peer-edges.spec.js';
import installStagingSuite from './install-staging.spec.js';
import installTarballCacheSuite from './install-tarball-cache.spec.js';
import pidAliveSuite from './pid-alive.spec.js';
import pkgJsonSuite from './pkg-json.spec.js';
import platformCheckSuite from './platform-check.spec.js';
import prefixSuite from './prefix.spec.js';
import prunePrefixSuite from './prune-prefix.spec.js';
import systemGiSuite from './system-gi.spec.js';

/** Can this host create a FILE symlink? Windows needs Developer Mode or elevation. */
function canCreateFileSymlink(): boolean {
    const dir = mkdtempSync(join(tmpdir(), 'gjsify-symlink-probe-'));
    try {
        writeFileSync(join(dir, 'target'), '');
        symlinkSync(join(dir, 'target'), join(dir, 'link'));
        return true;
    } catch {
        return false;
    } finally {
        rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
}

const skip: Record<string, string> = canCreateFileSymlink()
    ? {}
    : { 'still writes a relative symlink on POSIX': 'host cannot create file symlinks' };

run(
    {
        binShimSuite,
        detectNativePackagesSuite,
        installBackendNativeWarnSuite,
        installBackendParseSpecSuite,
        installCacheFsSuite,
        installExtraneousSuite,
        installLockSuite,
        installOptionalEdgesSuite,
        installPackumentCacheSuite,
        installPathSuite,
        installPeerEdgesSuite,
        installStagingSuite,
        installTarballCacheSuite,
        npmrcFilesSuite,
        pidAliveSuite,
        pkgJsonSuite,
        platformCheckSuite,
        prefixSuite,
        prunePrefixSuite,
        systemGiSuite,
    },
    { skip },
);
