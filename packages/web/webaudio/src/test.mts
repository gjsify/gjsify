import { run } from '@gjsify/unit';

import testSuiteDevice from './device.gjs.spec.js';
import testSuiteLifetime from './lifetime.gjs.spec.js';
import testSuiteWebaudio from './webaudio.spec.js';

run({ testSuiteDevice, testSuiteLifetime, testSuiteWebaudio });
