import { run } from '@gjsify/unit';
// on('Gl', …) in these specs needs the GTK/GDK probe registered — see `@gjsify/unit/gl`.
import '@gjsify/unit/gl';

import webgl1TestSuite from './webgl1.spec.js';
import webgl2TestSuite from './webgl2.spec.js';
import canvasSizingSuite from './html-canvas-element.spec.js';
import hidpiSuite from './hidpi.spec.js';
import ownContextSuite from './own-context.spec.js';
import lifetimeSuite from './webgl-bridge.lifetime.spec.js';
import replayableFramesSuite from './replayable-frames.spec.js';
import framesSuite from './webgl-bridge.frames.spec.js';
import clockSuite from './webgl-bridge.clock.spec.js';
import softwareRendererSuite from './software-renderer.spec.js';
import registerSuite from './register.spec.js';
import glsl1DesktopSuite from './context/shader-program/glsl1-desktop.spec.js';
import legacyFormatsSuite from './context/texture-management/legacy-formats.spec.js';
import shaderPrecisionSuite from './shader-precision.spec.js';
import legacyCoreProfileSuite from './legacy-core-profile.spec.js';

run({
    testSuite: async () => {
        await webgl1TestSuite();
        await webgl2TestSuite();
        await canvasSizingSuite();
        await hidpiSuite();
        await ownContextSuite();
        await lifetimeSuite();
        await clockSuite();
        await replayableFramesSuite();
        await framesSuite();
        await softwareRendererSuite();
        await glsl1DesktopSuite();
        await legacyFormatsSuite();
        await legacyCoreProfileSuite();
        await shaderPrecisionSuite();
    },
    registerSuite,
});
