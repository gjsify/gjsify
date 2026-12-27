import { run } from '@gjsify/unit';

import identitySuite from './identity.spec.js';
import tlsSuite from './tls.spec.js';
import gnutlsSuite from './gnutls.gjs.spec.js';
import pairingSuite from './pairing.spec.js';
import devicesSuite from './devices.spec.js';
import framesSuite from './frames.spec.js';
import websocketSuite from './websocket.spec.js';
import channelSuite from './channel.spec.js';
import channelLimitSuite from './channel-limit.spec.js';
import blobSuite from './blob.spec.js';
import beaconSuite from './beacon.spec.js';
import beaconProcessSuite, { CHILD_ENV } from './beacon.gjs.spec.js';
import raceSuite from './race.spec.js';
import relaySuite from './relay.spec.js';
import relayServerSuite from './relay/server.spec.js';
import relayedSuite from './relayed.spec.js';
import { beaconChild } from './beacon-child.js';

const child = process.env[CHILD_ENV];
if (child) {
    await beaconChild(child);
} else {
    run({
        identitySuite,
        tlsSuite,
        gnutlsSuite,
        pairingSuite,
        devicesSuite,
        framesSuite,
        websocketSuite,
        channelSuite,
        channelLimitSuite,
        blobSuite,
        beaconSuite,
        beaconProcessSuite,
        raceSuite,
        relaySuite,
        relayServerSuite,
        relayedSuite,
    });
}
