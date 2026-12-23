# AGENTS.md — `packages/infra/*` (build, CLI, resolver)

> Scope: this directory tree. Repo-wide rules live in the [root AGENTS.md](../../AGENTS.md) — read that first.

The three packages that carry their own rules:

| Package | Owns | Rules |
|---|---|---|
| `cli/` | `gjsify <cmd>`, install invariants, the committed `dist/*.gjs.mjs` bootstrap bundles | [cli/AGENTS.md](cli/AGENTS.md) |
| `rolldown-plugin-gjsify/` | the `--app <target>` build orchestrators + platform plugins | [rolldown-plugin-gjsify/AGENTS.md](rolldown-plugin-gjsify/AGENTS.md) |
| `resolve-npm/` | slot routing — how `--app <target>` resolves `@gjsify/<X>` | [resolve-npm/AGENTS.md](resolve-npm/AGENTS.md) |

`blueprint/` + `vite-plugin-blueprint/`: the parser/emitter (ADR 0053, no build step) and the
plugin every `--app` target loads a `.blp` through. A `.blp`'s exports are DERIVED from its AST,
never transcribed, and their types travel in a COMMITTED `x.d.blp.ts` sidecar beside the file —
written by the plugin or `gjsify blueprint types`, held by `scripts/check-blueprint-sidecars.mjs`
(bytes vs the emitter) and `scripts/check-blueprint-sidecar-format.mjs` (emitter vs the real
formatter, under fifteen configs). A sidecar is written in the CONSUMER's format: the emitters take
the project's options as a REQUIRED argument, `emitFormatForTree` resolves them the way
`gjsify format` does, and the filesystem half is `@gjsify/blueprint/oxfmt` — never the barrel,
because `adwaita-web` parses a `.blp` in the browser. Biome repos exclude `**/*.d.blp.ts` from
`files.includes`. What each export is, and why:
[ADR 0088](../../docs/adr/0088-a-blp-exports-its-ids-as-typed-names.md).

`install/` is the npm installer as a library (ADR 0160): apps use the root export, the CLI composes
the subpaths. Command policy (global layout, dev links, npm fallback) stays in `cli/`; its invariants
are listed in [cli/AGENTS.md](cli/AGENTS.md). It lives in long-running apps, so nothing may rely on
`process.exit()` cleaning up. Its `lib/esm` is minified: a script that needs a constant from it LOADS an
export, never greps the file. `src/lockfile-contract.ts` stays a leaf (no imports, no type syntax) because
`scripts/lockfile-contract.mjs` loads it from the source, the build and the published tarball.

`manifest-conformance/` is the ONE registry of "does this declaration match reality" rules —
plain committed `lib/*.mjs`, no build. Adding a `gjsify.*` manifest key without a rule fails
`field-coverage`; see the root AGENTS.md § Governance.

Committed-bundle freshness (why a green build is not evidence) is
[docs/build-artifacts.md](../../docs/build-artifacts.md); lint/format config is
[docs/lint-format.md](../../docs/lint-format.md).


