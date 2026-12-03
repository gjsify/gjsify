import { run } from '@gjsify/unit';

import caldavSuite from './caldav.spec.js';
import clientCacheSuite from './client-cache.spec.js';
import deltaSuite from './delta.spec.js';
import goaSuite from './goa.spec.js';
import edsSuite from './eds.gjs.spec.js';
import optionalSuite from './optional.spec.js';
import readSourcesSuite from './read-sources.spec.js';

run({ optionalSuite, caldavSuite, clientCacheSuite, deltaSuite, edsSuite, goaSuite, readSourcesSuite });
