import { run } from '@gjsify/unit';

import testSuiteLifetime from './lifetime.gjs.spec.js';
import testSuiteWebaudio from './webaudio.spec.js';

run({ testSuiteLifetime, testSuiteWebaudio });
