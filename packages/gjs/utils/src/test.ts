import { run } from '@gjsify/unit';
import fontMapSuite from './font-map.spec.js';
import gioErrorsSuite from './gio-errors.spec.js';
import hostOsSuite from './host-os.spec.js';
import hostProcessSuite from './host-process.spec.js';
import idleWorkSuite from './idle-work.spec.js';
import lagMonitorSuite from './lag-monitor.spec.js';
import logSuite from './log.spec.js';
import mainLoopSuite from './main-loop.spec.js';
import nativeLibrarySuite from './native-library.spec.js';
import nextTickSuite from './next-tick.spec.js';
import pathShapeSuite from './path-shape.spec.js';
import platformNamesSuite from './platform-names.spec.js';
import retiredTargetsSuite from './retired-targets.spec.js';
import systemGiDirsSuite from './system-gi-dirs.spec.js';
import xmlScanSuite from './xml-scan.spec.js';

run({
    fontMapSuite,
    gioErrorsSuite,
    hostOsSuite,
    hostProcessSuite,
    idleWorkSuite,
    lagMonitorSuite,
    logSuite,
    mainLoopSuite,
    nativeLibrarySuite,
    nextTickSuite,
    pathShapeSuite,
    platformNamesSuite,
    retiredTargetsSuite,
    systemGiDirsSuite,
    xmlScanSuite,
});
