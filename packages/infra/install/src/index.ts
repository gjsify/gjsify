// npm packages without npm, on Node and GJS. The subpath exports are the installer's
// building blocks `@gjsify/cli` composes; an application needs only what is named here.

export { parseNpmrc, type NpmrcConfig } from '@gjsify/npm-registry';

export type { LinkedBin } from './bin-links.js';
export type { InstalledTopLevel, SkippedScript } from './install-backend-native.js';
export type { ProgressEvent, ProgressPhase, ProgressReporter } from './install-progress.js';
export {
    install,
    installedVersion,
    uninstall,
    type PrefixInstallOptions,
    type PrefixInstallResult,
    type PrefixOptions,
} from './prefix.js';
