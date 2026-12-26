// The GLib half of the vocabulary: the main-loop sources a GNOME app schedules work with —
// `idle_add`, `timeout_add`, `source_remove` and the `PRIORITY_*` / `SOURCE_*` constants. The
// behaviour lives once in `@gjsify/adwaita-core` (`glib-timers.ts`, which states where a host
// event loop cannot honour GLib); this file is the namespace door over the host's `setTimeout`.
//
// The path helpers (`MAXUINT32`, `build_filenamev`, `get_current_dir`, `get_system_data_dirs`) live
// in `glib-paths.ts` of the core; the host has no filesystem, so `get_current_dir()` is `"/"` and
// `get_system_data_dirs()` is `[]`. A port that knows better replaces the member in its own file.
//
// `get_language_names` is the core's `glib-language.ts` over the host's language tags
// (`language-host.ts` over `language-source.ts` and its `.android` / `.ios` variants), read when it is CALLED: NativeScript has no ICU
// and so no `Intl`, only the platform's own list. The tag rule is in the core's header.
//
// `uri_escape_string` is the core's `glib-uri.ts`, a pure function over UTF-8 bytes;
// `unichar_isalpha` is `glib-unichar.ts`, a generated table (no `\p{L}`: no ICU on NativeScript).
//
// `Bytes` and `Error` are the ADR 0100 subset a `Gio.File` reads and fails with (`get_data`,
// `matches`, `code`, `message`), re-exported from the core's `glib-bytes.ts` / `glib-error.ts`.
//
// `Variant` is the ADR 0118 subset (`b i u d s` and arrays of them) `Gio.Settings` stores array
// keys with, re-exported from the core's `glib-variant.ts`.
//
// `get_monotonic_time`, `DateTime`, `random_int`, `base64_decode`, `VariantType`, `format_size` and
// `markup_escape_text` are the core's `glib-time.ts`, `glib-random.ts`, `glib-base64.ts`,
// `glib-variant.ts` and `glib-text.ts`. `getenv` answers `null`: the host has no environment.
//
// A TRUE SUBSET: everything else in GLib (`MainLoop`,
// `get_home_dir`, …) is absent, and the `gi://GLib` arm refuses it by name.

export {
    GLibBytes as Bytes,
    GLibDateTime as DateTime,
    GLibError as Error,
    GLibVariant as Variant,
    GLibVariantType as VariantType,
    base64Decode as base64_decode,
    formatSize as format_size,
    getMonotonicTime as get_monotonic_time,
    markupEscapeText as markup_escape_text,
    randomInt as random_int,
} from '@gjsify/adwaita-core';

import {
    buildFilenamev,
    createGLibTimers,
    getCurrentDir,
    getSystemDataDirs,
    languageNamesFromTags,
    MAXUINT32 as GLIB_MAXUINT32,
    unicharIsalpha,
    uriEscapeString,
} from '@gjsify/adwaita-core';
import { hostLanguageTags } from '../language-host.js';

const glib = createGLibTimers();

export const PRIORITY_HIGH = glib.PRIORITY_HIGH;
export const PRIORITY_DEFAULT = glib.PRIORITY_DEFAULT;
export const PRIORITY_HIGH_IDLE = glib.PRIORITY_HIGH_IDLE;
export const PRIORITY_DEFAULT_IDLE = glib.PRIORITY_DEFAULT_IDLE;
export const PRIORITY_LOW = glib.PRIORITY_LOW;
export const SOURCE_REMOVE = glib.SOURCE_REMOVE;
export const SOURCE_CONTINUE = glib.SOURCE_CONTINUE;
export const idle_add = glib.idle_add;
export const timeout_add = glib.timeout_add;
export const source_remove = glib.source_remove;
export const timeout_add_seconds = glib.timeout_add_seconds;
export const Source = glib.Source;

export const MAXUINT32 = GLIB_MAXUINT32;
export const build_filenamev = buildFilenamev;
export const get_current_dir = getCurrentDir;
export const get_system_data_dirs = getSystemDataDirs;
export const get_language_names = (): string[] => languageNamesFromTags(hostLanguageTags());
export const uri_escape_string = uriEscapeString;
export const unichar_isalpha = unicharIsalpha;

export const getenv = (_variable: string): string | null => null;
