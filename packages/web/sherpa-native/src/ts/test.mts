import { run } from '@gjsify/unit';

import testSuiteKeywords from './keywords.spec.js';
import testSuiteStreaming from './streaming.spec.js';

run({ testSuiteKeywords, testSuiteStreaming });
