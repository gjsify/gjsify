import '@gjsify/node-globals/register/process';
import '@gjsify/node-globals/register/buffer';
import '@gjsify/node-globals/register/timers';
import '@gjsify/node-globals/register/microtask';
import 'abort-controller/register'; // register AbortController/AbortSignal globals on GJS (no-op on Node)
import { run } from '@gjsify/unit';

import testSuite from './index.spec.js';
import callableTestSuite from './callable.spec.js';
import consumersTestSuite from './consumers/index.spec.js';
import promisesTestSuite from './promises/index.spec.js';
import edgeCasesTestSuite from './edge-cases.spec.js';
import readableEncodingTestSuite from './readable-encoding.spec.js';
import duplexCloseTestSuite from './duplex-close.spec.js';
import transformTestSuite from './transform.spec.js';
import pipeTestSuite from './pipe.spec.js';
import inheritanceTestSuite from './inheritance.spec.js';
import listenerAliasTestSuite from './listener-alias.spec.js';

run({
    testSuite,
    callableTestSuite,
    consumersTestSuite,
    promisesTestSuite,
    edgeCasesTestSuite,
    readableEncodingTestSuite,
    duplexCloseTestSuite,
    transformTestSuite,
    pipeTestSuite,
    inheritanceTestSuite,
    listenerAliasTestSuite,
});
