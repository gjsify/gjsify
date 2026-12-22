# 160. The npm installer is a library, and an app's prefix is resolved as a whole

- Status: **Accepted** (2026-12-22)
- Date: 2026-12-22
- Deciders: Pascal Garber
- Related: [ADR 0001](0001-install-clean-separation.md) (what an install may mutate, the prefix lock),
  [ADR 0065](0065-a-development-link-is-an-override-not-a-manifest.md) (dev links stay in the CLI),
  `packages/infra/install`, `packages/infra/cli`
- Consumer need: [JumpLink/lotsman#433](https://github.com/JumpLink/lotsman/issues/433)

## Context

Lotsman installs ACP adapters (npm packages) for people who may have no npm, from inside its GJS
process and inside a Flatpak. The installer that can do that existed, but only within `@gjsify/cli`,
which a GTK app cannot depend on.

`gjsify install -g` is also the wrong behaviour to copy. It resolves only the packages named in one
call, so two packages in the prefix that need different versions of one dependency overwrite each
other's hoisted copy.

## Decision

1. **`@gjsify/install`** (tier 1, Node and GJS) holds the resolver, lockfile, caches, platform filter,
   native-prebuild detection and bin launchers. `@gjsify/cli` depends on it.
2. **The root export is for applications**: `install`, `installedVersion`, `uninstall`, each on a prefix
   the caller names. The subpath exports are the parts the CLI composes. They follow the CLI's needs.
3. **An application's prefix is resolved as a whole.** Its `gjsify-lock.json` is the record of what was
   asked for. Packages a call does not name are pinned to the version they have.
4. **Command policy stays in the CLI**: the global layout, the GJS engine set, the npm fallback, dev
   links, `package.json` edits. Where the installer's error needs a command's name
   (`gjsify unlink`), the CLI passes the sentence in.
5. **The library must be safe in a process that lives on.** A package is extracted beside its
   destination and renamed into place, and a failed install returns only when all its workers stopped.

## Consequences

- `gjsify install` and `gjsify install -g` keep their behaviour. `-g` still resolves per call.
- A new npm name: `@gjsify/cli` has a required dependency on it, so the first publish must happen
  before the change merges ([publishing.md](../publishing.md)).
- The installer's tests now run on GJS as well. That found `fs.existsSync` answering `true` for a
  dangling symlink, fixed in `@gjsify/utils`.
- Package names, lockfile paths and bin entries come from outside and are confined to the prefix.
  Links in a package tarball are skipped, as npm does. Doing that showed `fs.rmSync` deleting an
  empty directory without `recursive` on GJS, fixed in `@gjsify/fs`.
