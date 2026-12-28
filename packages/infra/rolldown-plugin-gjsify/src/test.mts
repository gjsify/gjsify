import { run } from '@gjsify/unit';

import addonResolveSuite from './shims/addon-resolve.spec.js';
import browserGettextSuite from './app/browser.spec.js';
import nativescriptExternalSuite from './app/nativescript-external.spec.js';
import rnRouteManifestSuite from './plugins/rn-route-manifest.spec.js';
import cssAsStringSuite from './plugins/css-as-string.spec.js';
import gschemaSuite from './plugins/gschema.spec.js';
import gresourceSuite from './plugins/gresource.spec.js';
import gresourceTypesSuite from './plugins/gresource-types.spec.js';
import cssTypesSuite from './plugins/css-types.spec.js';
import giOptionalSuite from './plugins/gi-optional.spec.js';
import giRealSuite from './plugins/gi-real.spec.js';
import giSelectionSuite from './utils/gi-selection.spec.js';
import nativescriptGiSelectionSuite from './plugins/nativescript-gi-selection.spec.js';
import implicitGlobalAssignSuite from './plugins/implicit-global-assign.spec.js';
import asyncContextAwaitSuite from './plugins/async-context-await.spec.js';
import entryWrapperSuite from './utils/entry-wrapper.spec.js';
import zipPathSuite from './utils/zip-path.spec.js';
import autoGlobalsSuite from './utils/auto-globals.spec.js';
import processStubSuite from './plugins/process-stub.spec.js';
import textLoaderSuite from './plugins/text-loader.spec.js';
import selfGlobalSuite from './utils/self-global.spec.js';
import workerUrlSuite from './plugins/worker-url.spec.js';
import urlAssetsSuite from './utils/url-assets.spec.js';

run({
    addonResolveSuite,
    asyncContextAwaitSuite,
    autoGlobalsSuite,
    browserGettextSuite,
    cssAsStringSuite,
    cssTypesSuite,
    entryWrapperSuite,
    giOptionalSuite,
    giRealSuite,
    giSelectionSuite,
    gresourceSuite,
    gresourceTypesSuite,
    gschemaSuite,
    implicitGlobalAssignSuite,
    nativescriptExternalSuite,
    processStubSuite,
    nativescriptGiSelectionSuite,
    rnRouteManifestSuite,
    selfGlobalSuite,
    textLoaderSuite,
    urlAssetsSuite,
    workerUrlSuite,
    zipPathSuite,
});
