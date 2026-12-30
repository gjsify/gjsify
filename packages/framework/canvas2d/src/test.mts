import { run } from '@gjsify/unit';

import animationFramesTestSuite from './animation-frames.gjs.spec.js';
import clockTestSuite from './clock.gjs.spec.js';
import conformanceGjsTestSuite from './conformance.gjs.spec.js';
import testSuite from './index.spec.js';
import registerSuite from './register.spec.js';

run({ testSuite, registerSuite, clockTestSuite, animationFramesTestSuite, conformanceGjsTestSuite });
