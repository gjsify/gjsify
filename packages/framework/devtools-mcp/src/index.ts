// @gjsify/devtools-mcp — MCP↔devtools bridge core (GJS).
// Pure named exports.

export { runDevtoolsMcp } from './run-server.js';
export { runDevtoolsCli } from './cli.js';
export type { DevtoolsCliClient, DevtoolsCliGlobalOptions, RunDevtoolsCliOptions } from './cli.js';
export { DbusDevtoolsClient } from './dbus-client.js';
export type { DbusDevtoolsClientOptions, DevtoolsInstanceRef } from './dbus-client.js';
export * from './ssh-relay.js';
export { SSH_HOST_ENV, SSH_OPTIONS_ENV, SSH_REMOTE_ADDRESS_ENV, sshTargetFromEnv } from './ssh-transport.js';
export { chooseClientTransport } from './transport-choice.js';
export type { ClientTransportChoice } from './transport-choice.js';
export { registerGenericTools } from './generic-tools.js';
export { dbusError } from './error-map.js';
export { fail, image, ok } from './tool-result.js';
export type { ToolResult } from './tool-result.js';
export { GjsStdioTransport } from './stdio-transport.js';
export type { DevtoolsProfileOptions, DevtoolsToolProfile, GenericToolName, McpToolContext } from './profile.js';
export { registerStorybookTools, storybookProfile } from './profiles/storybook.js';
export { registerBrowserTools, browserProfile } from './profiles/browser.js';
export { registerCdpTools, cdpProfile } from './profiles/cdp.js';

// NativeScript transport + profile (V8 CDP inspector instead of DBus).
export { NsCdpClient } from './transports/ns-cdp-client.js';
export type { NsCdpConnectOptions } from './transports/ns-cdp-client.js';
export { nativescriptProfile, registerNsGenericTools, runNativescriptMcp } from './profiles/nativescript.js';
export type { NativescriptToolProfile, NsMcpToolContext } from './profiles/nativescript.js';

// Re-export the transport-agnostic contract so a profile needs one import.
export * from '@gjsify/devtools-protocol';
