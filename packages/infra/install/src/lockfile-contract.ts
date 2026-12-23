// Which lockfile formats this installer writes and reads.
//
// A leaf on purpose: no imports, and no type syntax, so this file and its built
// `lib/esm/lockfile-contract.js` are both plain ES modules. `scripts/lockfile-contract.mjs`
// LOADS them, here and out of the published tarball. A bundler may rename and inline
// everything else, but not an entry's exports.

/**
 * v3 adds the per-entry platform declaration (`os`/`cpu`/`libc`) plus `optional`,
 * which together let a foreign-platform package be recorded without being
 * installed. v4 adds the per-entry `optionalDependencies` map, without which the
 * optionality fixpoint cannot see WHICH of an entry's edges are optional and a
 * name declared in both blocks comes out required (`install-backend-native.ts`,
 * header note, invariant 3). Older lockfiles are still READ — see `readLockfile` there.
 */
export const LOCKFILE_VERSION = 4;
/**
 * Lockfile versions this CLI can read. A v2 file is a valid pin set that merely
 * predates the platform fields; rejecting it (the old `!== LOCKFILE_VERSION →
 * null` behaviour) discards the whole file and lets the following fresh resolve
 * bump every `^`-range to the newest in-range version — the silent churn lockfile
 * preservation exists to prevent, on every user's first install after a CLI
 * upgrade.
 *
 * READING an older file is not TRUSTING it for everything: only the current
 * version short-circuits the resolve (in `installPackagesNative`), so a v2/v3 file
 * seeds version preservation and is then rewritten. `--immutable` must consume
 * what it was handed verbatim, so there alone a pre-v4 file keeps its pre-v4 edge
 * fidelity — a both-blocks optional dep is judged required, exactly as before
 * this fix, which is an unchanged outcome rather than a new failure, and one
 * plain `gjsify install` upgrades the file. Failing `--immutable` on an
 * old-but-readable lockfile would instead break every CI whose committed file
 * predates this CLI.
 */
export const READABLE_LOCKFILE_VERSIONS = new Set([2, 3, LOCKFILE_VERSION]);
