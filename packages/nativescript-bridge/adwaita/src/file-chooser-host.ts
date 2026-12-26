// How the NativeScript door answers `Gtk.FileDialog` (ADR 0100 § 2, § 3, § 5). The subset itself —
// argument checks, the async/finish pairs, `Gio.File`, the stream — is `@gjsify/adwaita-core`'s; this
// file is the driver below it, registered on import. The picker is `./file-chooser-source.ts` and its
// `.android` variant; the intent it sends is `./file-chooser-intent.ts`.
//
// A picker the user backs out of is `Gtk.DialogError.DISMISSED`; anything the platform throws
// becomes `Gtk.DialogError.FAILED` in the core, with the cause in the message.

import {
    dismissedError,
    registerFileChooserDriver,
    type FileChooserDriver,
    type FileChooserHandle,
    type FileChooserRequest,
} from '@gjsify/adwaita-core';

import { safIntentSpec, type SafIntentSpec } from './file-chooser-intent.js';
import { pickPlatformDocuments } from './file-chooser-source.js';

/** Picks the documents an intent asks for, one unless `intent.multiple`; `null` when the user backed out. */
export type DocumentSource = (
    intent: SafIntentSpec,
    request: FileChooserRequest,
) => Promise<FileChooserHandle | readonly FileChooserHandle[] | null>;

let replacement: DocumentSource | null = null;

/** @internal A seam for the specs: `null` restores the platform's own. */
export function useDocumentSource(source: DocumentSource | null): void {
    replacement = source;
}

async function pick(
    kind: 'open' | 'open-multiple' | 'save',
    request: FileChooserRequest,
): Promise<readonly FileChooserHandle[]> {
    const intent = safIntentSpec(kind, request);
    const picked = await (replacement ? replacement(intent, request) : pickPlatformDocuments(intent));
    const handles = picked === null ? [] : 'basename' in picked ? [picked] : picked;
    if (handles.length === 0) throw dismissedError();
    return handles;
}

// No `selectFolder`: a tree picked on Android has no path a `Gio.File` could list, so the core refuses it.
export const nativeFileChooserDriver: FileChooserDriver = {
    open: async (request) => (await pick('open', request))[0]!,
    openMultiple: (request) => pick('open-multiple', request),
    save: async (request) => (await pick('save', request))[0]!,
};

registerFileChooserDriver(nativeFileChooserDriver);
