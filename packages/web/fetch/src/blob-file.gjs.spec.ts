// The temp file behind an XHR blob — GJS-only.
//
// Two programs used to share `<tmp>/gjsify-blob-<counter>`, so one could decode the other's
// image, or lose its own file between write and decode.

import { describe, expect, it, on } from '@gjsify/unit';

export default async () => {
    await on('Gjs', async () => {
        const { default: Gio } = await import('gi://Gio?version=2.0');
        const { default: GLib } = await import('gi://GLib?version=2.0');
        const { removeAbandonedBlobDirs, writeBlobFile } = await import('./utils/blob-file.js');

        const exists = (path: string) => GLib.file_test(path, GLib.FileTest.EXISTS);
        const loadBlob = () =>
            new Promise<Blob & { _tmpPath: string }>((resolve, reject) => {
                const xhr = new XMLHttpRequest();
                xhr.open('GET', 'data:image/png;base64,aGVsbG8=');
                xhr.responseType = 'blob';
                xhr.onload = () => resolve(xhr.response);
                xhr.onerror = () => reject(new Error('xhr error'));
                xhr.send();
            });

        const removeDirOf = (file: string) => {
            const dir = GLib.path_get_dirname(file);
            const names = [...Gio.File.new_for_path(dir).enumerate_children('standard::name', 0, null)];
            for (const info of names) GLib.unlink(GLib.build_filenamev([dir, info.get_name()]));
            GLib.rmdir(dir);
            return dir;
        };

        await describe('XHR blob files', async () => {
            await it('puts a blob where no other program or user can reach it', async () => {
                const { _tmpPath } = await loadBlob();
                const dir = GLib.path_get_dirname(_tmpPath);
                expect(dir).not.toBe(GLib.get_tmp_dir());
                const info = Gio.File.new_for_path(dir).query_info('unix::mode', Gio.FileQueryInfoFlags.NONE, null);
                expect(info.get_attribute_uint32('unix::mode') & 0o777).toBe(0o700);
            });

            await it('gives every blob its own file and removes it on revoke', async () => {
                const [a, b] = [await loadBlob(), await loadBlob()];
                expect(a._tmpPath).not.toBe(b._tmpPath);
                URL.revokeObjectURL(URL.createObjectURL(a));
                expect(exists(a._tmpPath)).toBe(false);
                expect(exists(b._tmpPath)).toBe(true);
            });

            await it('starts a new directory when a tmp cleaner took the old one', async () => {
                const first = writeBlobFile(new Uint8Array([1]), '.bin');
                const dir = removeDirOf(first);
                const second = writeBlobFile(new Uint8Array([2]), '.bin');
                expect(exists(second)).toBe(true);
                expect(GLib.path_get_dirname(second)).not.toBe(dir);
            });

            await it('does not write into what somebody put in the place of its directory', async () => {
                const dir = removeDirOf(writeBlobFile(new Uint8Array([1]), '.bin'));
                const foreign = GLib.dir_make_tmp('gjsify-foreign-XXXXXX');
                Gio.File.new_for_path(dir).make_symbolic_link(foreign, null);
                const path = writeBlobFile(new Uint8Array([2]), '.bin');
                expect(GLib.path_get_dirname(path)).not.toBe(dir);
                GLib.unlink(dir);
                // Fails while a blob was written through the link.
                expect(GLib.rmdir(foreign)).toBe(0);
            });

            await it('still writes blobs where unix sockets do not exist', async () => {
                removeDirOf(writeBlobFile(new Uint8Array([1]), '.bin'));
                // Makes the sweep ask about a directory too, not only the new owner.
                const other = GLib.dir_make_tmp('gjsify-blob-XXXXXX');
                const newSocket = Gio.Socket.new;
                let refused = 0;
                Gio.Socket.new = () => {
                    refused++;
                    throw new Error('address family not supported');
                };
                let paths: string[] = [];
                try {
                    paths = [0, 1].map((n) => writeBlobFile(new Uint8Array([n]), '.bin'));
                } finally {
                    Gio.Socket.new = newSocket;
                }
                expect(refused >= 2).toBe(true);
                expect(paths.every(exists)).toBe(true);
                expect(exists(other)).toBe(true);
                GLib.rmdir(other);
                removeDirOf(paths[0]);
            });
        });

        await describe('XHR blob files at the end of the program', async () => {
            const writeTwo = () => [1, 2].map((n) => writeBlobFile(new Uint8Array([n]), '.bin'));

            await it('go with a GApplication that shuts down', async () => {
                const app = new Gio.Application({ flags: Gio.ApplicationFlags.NON_UNIQUE });
                app.set_default();
                let files: string[] = [];
                app.connect('activate', () => {
                    files = writeTwo();
                });
                app.run([]);
                expect(files.length).toBe(2);
                expect(exists(GLib.path_get_dirname(files[0]))).toBe(false);
            });

            await it('go with process.exit()', async () => {
                const files = writeTwo();
                expect(files.every(exists)).toBe(true);
                process.emit('exit', 0);
                expect(exists(GLib.path_get_dirname(files[0]))).toBe(false);
                // Whoever still asks for a blob gets one.
                const late = writeBlobFile(new Uint8Array([3]), '.bin');
                expect(exists(late)).toBe(true);
                removeDirOf(late);
            });
        });

        await describe('removeAbandonedBlobDirs', async () => {
            const tmp = GLib.dir_make_tmp('gjsify-sweep-XXXXXX');
            const program = (name: string) => {
                const dir = GLib.build_filenamev([tmp, `gjsify-blob-${name}`]);
                GLib.mkdir(dir, 0o700);
                GLib.file_set_contents(GLib.build_filenamev([dir, '0.png']), new Uint8Array([1]));
                return dir;
            };
            const listenIn = (dir: string) => {
                const socket = Gio.Socket.new(Gio.SocketFamily.UNIX, Gio.SocketType.STREAM, Gio.SocketProtocol.DEFAULT);
                socket.bind(Gio.UnixSocketAddress.new(GLib.build_filenamev([dir, 'owner'])), false);
                socket.listen();
                return socket;
            };

            await it('removes the files of a program that ended, and only those', async () => {
                const ended = program('ended');
                listenIn(ended).close();
                const running = program('running');
                const owner = listenIn(running);
                const unknown = program('no-socket');

                // Twice: asking must not use up a running program's answer.
                removeAbandonedBlobDirs(tmp);
                removeAbandonedBlobDirs(tmp);

                expect(exists(ended)).toBe(false);
                expect(exists(GLib.build_filenamev([running, '0.png']))).toBe(true);
                expect(exists(GLib.build_filenamev([unknown, '0.png']))).toBe(true);

                owner.close();
                removeAbandonedBlobDirs(tmp);
                expect(exists(running)).toBe(false);

                GLib.unlink(GLib.build_filenamev([unknown, '0.png']));
                GLib.rmdir(unknown);
            });

            await it('does not follow a link to a directory that looks abandoned', async () => {
                const target = GLib.dir_make_tmp('gjsify-sweep-target-XXXXXX');
                listenIn(target).close();
                const file = GLib.build_filenamev([target, 'letter.txt']);
                GLib.file_set_contents(file, new Uint8Array([1]));
                const link = GLib.build_filenamev([tmp, 'gjsify-blob-link']);
                Gio.File.new_for_path(link).make_symbolic_link(target, null);

                removeAbandonedBlobDirs(tmp);

                expect(exists(file)).toBe(true);
                for (const path of [link, file, GLib.build_filenamev([target, 'owner'])]) GLib.unlink(path);
                GLib.rmdir(target);
            });

            await it('leaves a program alone whose backlog is full', async () => {
                const busy = program('busy');
                const owner = listenIn(busy);
                for (let i = 0; i < 200; i++) removeAbandonedBlobDirs(tmp);
                expect(exists(GLib.build_filenamev([busy, '0.png']))).toBe(true);
                owner.close();
                removeAbandonedBlobDirs(tmp);
                GLib.rmdir(tmp);
                expect(exists(tmp)).toBe(false);
            });
        });
    });
};
