import { run } from '@gjsify/unit';

import identitySuite from './identity.spec.js';
import tlsSuite from './tls.spec.js';
import gnutlsSuite from './gnutls.gjs.spec.js';
import pairingSuite from './pairing.spec.js';
import devicesSuite from './devices.spec.js';
import framesSuite from './frames.spec.js';
import channelSuite from './channel.spec.js';

run({ identitySuite, tlsSuite, gnutlsSuite, pairingSuite, devicesSuite, framesSuite, channelSuite });
