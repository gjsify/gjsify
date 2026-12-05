// @gjsify/adwaita-app — test entry. Aggregates the pure-logic suites that run on
// both GJS and Node. The GTK widget modules (application/nav-shell/dialogs/
// toast/file-dialog) are type-checked + built but need a display to exercise.

import { run } from '@gjsify/unit';

import appearanceMappingSuite from './appearance/mapping.spec.js';
import appIconDirSuite from './app-icon-dir.spec.js';
import appdataSuite from './appdata.spec.js';
import dockReopenSuite from './dock-reopen.spec.js';
import devHooksSuite from './dev-hooks.spec.js';
import dialogModelSuite from './dialog-model.spec.js';
import launchArgvSuite from './launch-argv.spec.js';
import localeDirSuite from './locale-dir.spec.js';
import localeEnvSuite from './locale-env.spec.js';
import navModelSuite from './nav-model.spec.js';
import profileSuite from './profile.spec.js';
import viewLoaderSuite from './view-loader.spec.js';
import windowCommonSuite from './window-common.spec.js';

run({
    appIconDirSuite,
    appearanceMappingSuite,
    appdataSuite,
    devHooksSuite,
    dockReopenSuite,
    dialogModelSuite,
    launchArgvSuite,
    localeDirSuite,
    localeEnvSuite,
    navModelSuite,
    profileSuite,
    viewLoaderSuite,
    windowCommonSuite,
});
