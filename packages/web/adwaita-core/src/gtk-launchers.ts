// `Gtk.UriLauncher` and `Gtk.FileLauncher`, renderer-free: the async/finish pair and the errors are
// here, opening is the port's (`PlatformHost.openUri`, `openFile`).
//
// Success means the platform took the request. No platform here says which application answered.
//
// Reference: gtk gtk/gtkurilauncher.c, gtk/gtkfilelauncher.c
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

import { AsyncResult, dialogError, runAsync, type AsyncReadyCallback } from './file-chooser.js';
import { DialogError, GLibError } from './glib-error.js';

export interface LauncherHost {
    openUri(uri: string): void;
    /** Hands a local file to the application that shows its type. Absent where no file has a path. */
    openFile?(path: string): void;
}

/** As much of `Gio.File` as a launcher reads. */
export interface LaunchableFile {
    get_path(): string | null;
    get_uri(): string;
}

function failed(message: string): GLibError {
    return new GLibError(DialogError, DialogError.FAILED, message);
}

/** The two launchers over one port's platform. */
export function createLaunchers(host: LauncherHost) {
    class UriLauncher {
        uri: string | null;

        constructor(params: { uri?: string | null } = {}) {
            this.uri = params.uri ?? null;
        }

        static new(uri: string | null): UriLauncher {
            return new UriLauncher({ uri });
        }

        get_uri(): string | null {
            return this.uri;
        }

        set_uri(uri: string | null): void {
            this.uri = uri;
        }

        launch(_parent: unknown, cancellable: unknown, callback: AsyncReadyCallback): void {
            const { uri } = this;
            const work = async (): Promise<boolean> => {
                if (!uri) throw failed('No URI to launch');
                host.openUri(uri);
                return true;
            };
            runAsync(this, 'launch', cancellable, callback, work, dialogError);
        }

        launch_finish(result: unknown): boolean {
            return AsyncResult.take(result, this, 'launch') as boolean;
        }
    }

    class FileLauncher {
        file: LaunchableFile | null;

        constructor(params: { file?: LaunchableFile | null } = {}) {
            this.file = params.file ?? null;
        }

        static new(file: LaunchableFile | null): FileLauncher {
            return new FileLauncher({ file });
        }

        get_file(): LaunchableFile | null {
            return this.file;
        }

        set_file(file: LaunchableFile | null): void {
            this.file = file;
        }

        launch(_parent: unknown, cancellable: unknown, callback: AsyncReadyCallback): void {
            const { file } = this;
            const work = async (): Promise<boolean> => {
                if (!file) throw failed('No file to launch');
                const path = file.get_path();
                if (path === null) host.openUri(file.get_uri());
                else if (host.openFile === undefined) throw failed('This platform cannot open a local file');
                else host.openFile(path);
                return true;
            };
            runAsync(this, 'launch', cancellable, callback, work, dialogError);
        }

        launch_finish(result: unknown): boolean {
            return AsyncResult.take(result, this, 'launch') as boolean;
        }
    }

    return { UriLauncher, FileLauncher };
}
