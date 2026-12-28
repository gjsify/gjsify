import { run } from '@gjsify/unit';

import testSuiteTls from './index.spec.js';
import testSuiteTlsCert from './cert.spec.js';
import testSuiteTlsGjs from './tls.gjs.spec.js';
import testSuiteCaVerify from './ca-verify.spec.js';
import testSuiteCaVerifyGjs from './ca-verify.gjs.spec.js';
import testSuiteGivenSocket from './given-socket.spec.js';
import testSuiteDuplexSocket from './duplex-socket.spec.js';
import testSuiteDuplexBridge from './internal/duplex-bridge.gjs.spec.js';
import testSuiteStarttlsUpgrade from './starttls-upgrade.gjs.spec.js';
import testSuiteStarttlsServer from './starttls-server.spec.js';
import testSuiteNegotiation from './negotiation.spec.js';
import testSuitePin from './pin.spec.js';
import testSuiteSniParser from './internal/sni-parser.spec.js';
import testSuiteLargeWrite from './large-write.spec.js';
import testSuiteDestroyFull from './destroy-full.spec.js';
import testSuiteTransformEnd from './transform-end.spec.js';
import testSuiteSessionTicket from './session-ticket.spec.js';
import testSuiteSessionAccess from './session-access.gjs.spec.js';

run({
    testSuiteTls,
    testSuiteTlsCert,
    testSuiteTlsGjs,
    testSuiteCaVerify,
    testSuiteCaVerifyGjs,
    testSuiteGivenSocket,
    testSuiteDuplexSocket,
    testSuiteDuplexBridge,
    testSuiteStarttlsUpgrade,
    testSuiteStarttlsServer,
    testSuiteNegotiation,
    testSuitePin,
    testSuiteSniParser,
    testSuiteSessionAccess,
    testSuiteSessionTicket,
    testSuiteLargeWrite,
    testSuiteDestroyFull,
    testSuiteTransformEnd,
});
