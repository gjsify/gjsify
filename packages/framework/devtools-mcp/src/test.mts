import { run } from '@gjsify/unit';

import cliSuite from './cli.spec.js';
import dbusClientSuite from './dbus-client.spec.js';
import errorMapSuite from './error-map.spec.js';
import sshRelaySuite from './ssh-relay.spec.js';
import sshTransportSuite from './ssh-transport.spec.js';
import transportChoiceSuite from './transport-choice.spec.js';
import cdpProfileSuite from './profiles/cdp.spec.js';

run({
    cliSuite,
    dbusClientSuite,
    errorMapSuite,
    sshRelaySuite,
    sshTransportSuite,
    transportChoiceSuite,
    cdpProfileSuite,
});
