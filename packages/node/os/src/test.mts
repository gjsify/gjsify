import { run } from '@gjsify/unit';
import testSuite from './index.spec.js';
import procIPv4TestSuite from './proc-ipv4.spec.js';
import signalsTestSuite from './signals.spec.js';
run({ testSuite, procIPv4TestSuite, signalsTestSuite });
