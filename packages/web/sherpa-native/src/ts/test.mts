import { run } from '@gjsify/unit';

import testSuiteKeywords from './keywords.spec.js';
import testSuiteOpen from './open.spec.js';
import testSuiteStreaming from './streaming.spec.js';

run({ testSuiteKeywords, testSuiteOpen, testSuiteStreaming });
