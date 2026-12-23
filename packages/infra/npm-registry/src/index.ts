// npm registry client for the gjsify install backend.
// Cross-platform (Node + GJS) - uses globalThis.fetch + SubtleCrypto only.
// Reference: refs/npm-cli/workspaces/libnpmfetch + refs/bun/src/install/npm.zig.
//
// Barrel — re-exports only. Implementation lives in the sibling modules:
//   types.ts      shared shapes (NpmrcConfig, Packument*, FetchOptions)
//   errors.ts     PackageNotFoundError / IntegrityError / RegistryTimeoutError /
//                 RegistryUnreachableError
//   npmrc.ts      DEFAULT_REGISTRY, registryFor, parseNpmrc
//   auth.ts       buildHeaders, resolveAuthForUrl
//   retry.ts      fetchWithRetry (backoff + per-request timeout)
//   integrity.ts  verifyIntegrity (SRI), strongestIntegrity, integrityFromShasum
//   packument.ts  packumentUrl, assertPackument, fetchPackument(Conditional)
//   tarball.ts    fetchTarball
//   url.ts        redactUrls, splitUserinfo
//   whoami.ts     whoami

export type { FetchOptions, NpmrcConfig, Packument, PackumentDist, PackumentVersion } from './types.js';
export { IntegrityError, PackageNotFoundError, RegistryTimeoutError, RegistryUnreachableError } from './errors.js';
export { DEFAULT_REGISTRY, parseNpmrc, registryFor } from './npmrc.js';
export { buildHeaders, resolveAuthForUrl } from './auth.js';
export { fetchWithRetry } from './retry.js';
export { integrityFromShasum, strongestIntegrity, type StrongestIntegrity, verifyIntegrity } from './integrity.js';
export {
    assertPackument,
    type ConditionalPackument,
    fetchPackument,
    fetchPackumentConditional,
    packumentUrl,
} from './packument.js';
export { fetchTarball } from './tarball.js';
export { redactUrls, splitUserinfo } from './url.js';
export { whoami, type WhoamiResult } from './whoami.js';
