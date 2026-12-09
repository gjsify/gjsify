# 154. A host can deny its own window to the devtools bridge

- Status: **Accepted** (2026-12-09)
- Date: 2026-12-09
- Deciders: Pascal Garber
- Related: [ADR 0106](0106-mcp-tools-register-per-granted-capability.md) (MCP tools register per granted capability),
  `packages/framework/devtools-protocol`, `packages/framework/devtools-mcp`

## Context

The devtools bridge (`gjsify debug`, `@gjsify/devtools-mcp`) lets an agent drive a running GTK app:
screenshots, key presses, widget activation, GActions. That is the point. It is also a problem when
the app is an agent host such as an ACP client. The host shows the dialog that asks a person to
approve the agent's tool calls. If the agent the host started can reach the host's own window
through the bridge, it can press "Allow" on its own request. The approval then means nothing.

Driving a *different* instance of the same app is legitimate and wanted: a stable build hosts the
agent, the agent tests a development build. So the guard must refuse exactly one bus name, not the
app id.

## Decision

`GJSIFY_DEVTOOLS_DENY` holds bus names, separated by commas or whitespace. Before dialing, the bridge
resolves the target `(base, instance)` to its bus name with `resolveBusAddress` and refuses with an
error naming the variable if that name is listed (`deniedDevtoolsTarget`). The comparison is on the
resolved name, so another instance label of the same app stays reachable.

A host that starts an agent sets the variable in the agent's environment to its OWN resolved bus
name. The bridge inherits it from the agent.

The check applies only to local targets. Over SSH the same name is an instance on another device,
not the host's window.

## Consequences

- The guard sits at the single place every local target passes, the `DbusDevtoolsClient`
  constructor, so no profile can skip it.
- It is a guard against an accident and a careless agent, not a sandbox. An agent that can run
  arbitrary commands can unset the variable or call `gdbus` directly. A host that needs more must
  not give the agent a shell.
- An explicit `--address` still passes through the check, because the check keys on the bus name,
  not on the transport.
