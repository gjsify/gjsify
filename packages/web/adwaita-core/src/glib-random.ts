// `GLib.random_int`: any 32-bit unsigned integer. Like GLib's, not for secrets.
//
// Reference: GLib glib/grand.c (g_random_int)

export function randomInt(): number {
    return Math.floor(Math.random() * 0x1_0000_0000);
}
