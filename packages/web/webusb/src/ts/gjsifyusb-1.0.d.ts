/**
 * Type Definitions for Gjs (https://gjs.guide/)
 *
 * These type definitions are automatically generated, do not edit them by hand.
 * If you found a bug fix it in `ts-for-gir` or create a bug report on https://github.com/gjsify/ts-for-gir
 *
 * The based EJS template file is used for the generated .d.ts file of each GIR module like Gtk-4.0, GObject-2.0, ...
 */

declare module 'gi://GjsifyUsb?version=1.0' {
    // Module dependencies
    import type GObject from '@girs/gobject-2.0';
    import type GLib from '@girs/glib-2.0';

    export namespace GjsifyUsb {
        /**
         * GjsifyUsb-1.0
         */

        /**
         * Error codes for `GJSIFY_USB_ERROR`.
         * @gir-type Struct
         */
        class Error extends GLib.Error {
            static $gtype: GObject.GType<GLib.Error>;

            // Static fields
            /**
             * the syscall failed. The message carries errno's
             *   own text, and the code is recoverable from it.
             */
            static FAILED: number;

            /**
             * an argument was out of range (a
             *   negative length, a bad request type, an unopened descriptor).
             */
            static INVALID_ARGUMENT: number;

            /**
             * the transfer did not finish within the caller's
             *   timeout.
             */
            static TIMEOUT: number;

            /**
             * the running kernel does not implement the
             *   ioctl this call needs.
             */
            static NOT_SUPPORTED: number;

            // Constructors
            constructor(options: { message: string; code: number });
        }

        /**
         * Performs a bulk transfer with USBDEVFS_BULK. The endpoint's direction bit
         * decides the stage; `out_data` of `null` means the transfer only reads.
         * @param fd a descriptor from `gjsify_usb_open()`.
         * @param endpoint the endpoint address, including the direction bit.
         * @param out_data the data to send, or `null`   for a transfer with no OUT stage.
         * @param in_length the number of bytes to read back.
         * @param timeout_ms the timeout in milliseconds; 0 means "wait forever".
         * @returns the bytes read back, or `null` on a   transfer that reads nothing. An error is always signalled through `error`.
         */
        function bulk(
            fd: number,
            endpoint: number,
            out_data: Uint8Array | string | null,
            in_length: bigint | number,
            timeout_ms: number,
        ): [GLib.Bytes | null, number];

        /**
         * Claims an interface with USBDEVFS_CLAIMINTERFACE, which hands the interface
         * to this process: the kernel then refuses to let anybody else drive it.
         *
         * ON EBUSY THE INTERFACE IS DISCONNECTED AND THE CLAIM IS RETRIED ONCE. EBUSY
         * means another process (a udev rule, a vendor daemon, a leftover
         * libusb-based tool) already holds the interface, and the only way to take it
         * is USBDEVFS_DISCONNECT, which tells the kernel to treat the device as
         * unplugged for every driver EXCEPT the one that issues it. The disconnect
         * takes effect for the INTERFACE it names, and the claim is then retried once.
         * A second EBUSY is reported as an error — the interface is genuinely in use
         * by something that survives the disconnect, and retrying would not change
         * that.
         * @param fd a descriptor from `gjsify_usb_open()`.
         * @param _interface the interface number to claim.
         * @returns 0 on success, -1 with `error` set.
         */
        function claim_interface(fd: number, _interface: number): number;

        /**
         * Clears a stalled endpoint's halt condition with USBDEVFS_CLEAR_HALT, so the
         * next transfer on it is attempted instead of failing immediately.
         * @param fd a descriptor from `gjsify_usb_open()`.
         * @param endpoint the endpoint whose halt condition to clear.
         * @returns 0 on success, -1 with `error` set.
         */
        function clear_halt(fd: number, endpoint: number): number;

        /**
         * Closes the descriptor. Safe to call with -1, which is what the caller's
         * error path usually holds.
         * @param fd a descriptor from `gjsify_usb_open()`.
         * @returns 0 on success, -1 with errno set.
         */
        function close(fd: number): number;

        /**
         * Performs a control transfer with USBDEVFS_CONTROL. The kernel performs the
         * whole transfer synchronously and applies `timeout_ms` itself, so a device that
         * stops answering cannot wedge the caller.
         *
         * A transfer larger than 4096 bytes is FINE here: this library does not go
         * through libusb, and the kernel's usbfs control path has no such limit. That
         * is the whole reason this library exists (see the file header).
         * @param fd a descriptor from `gjsify_usb_open()`.
         * @param request_type the bmRequestType byte: direction, type and recipient.
         * @param request the bRequest byte.
         * @param value the wValue field.
         * @param index the wIndex field.
         * @param out_data the data to send, or `null`   for a transfer with no OUT stage.
         * @param in_length the number of bytes to read back.
         * @param timeout_ms the timeout in milliseconds; 0 means "wait forever".
         * @returns the bytes read back, or `null` on a   transfer that reads nothing. An error is always signalled through `error`.
         */
        function control(
            fd: number,
            request_type: number,
            request: number,
            value: number,
            index: number,
            out_data: Uint8Array | string | null,
            in_length: bigint | number,
            timeout_ms: number,
        ): [GLib.Bytes | null, number];

        /**
         * SUBMITS a control transfer as a URB and then ABANDONS it — the pattern an
         * oversized GET_STATUS needs.
         *
         * The problem it solves: a device that answers a control request with MORE
         * bytes than the caller can accept makes the SYNCHRONOUS path fail outright
         * (the kernel's usbfs control handler has a fixed buffer), while the
         * asynchronous path delivers the surplus into the URB's buffer and reports the
         * real length. This call submits the URB, waits for the kernel to have
         * completed the data stage, and then throws the URB away with
         * USBDEVFS_DISCARDURB, keeping only the status and the number of bytes that
         * actually arrived. That is what a Nintendo Switch RCM in console mode
         * answers a GET_STATUS with: 0x7000 bytes where the caller wanted a status
         * byte.
         *
         * The URB is submitted with USBDEVFS_SUBMITURB, type CONTROL, endpoint 0, and
         * a zero-length buffer for the data stage; the kernel then reports the
         * overflow. The wait is a USBDEVFS_REAPURB, which BLOCKS until the URB is
         * done — this call therefore takes as long as the device takes, and a device
         * that never answers blocks it forever. There is no timeout in the usbfs
         * asynchronous path.
         * @param fd a descriptor from `gjsify_usb_open()`.
         * @param request_type the bmRequestType byte.
         * @param request the bRequest byte.
         * @param value the wValue field.
         * @param index the wIndex field.
         * @param in_length the number of bytes the device would send if it answered.
         * @returns 0 on success, -1 with `error` set.
         */
        function control_abort(
            fd: number,
            request_type: number,
            request: number,
            value: number,
            index: number,
            in_length: bigint | number,
        ): [number, number, number];

        /**
         * SUBMITS a control transfer as a URB, WAITS, and then THROWS IT AWAY — the
         * pattern a request whose reply never comes needs.
         *
         * The difference from `gjsify_usb_control_abort()` is the direction and the
         * data stage. This call submits a transfer the HOST SENDS: the OUT stage
         * carries `out_length` bytes, and that length goes into the setup packet's
         * wLength. `gjsify_usb_control_abort()` submits a transfer the DEVICE sends,
         * with no data stage at all.
         *
         * The sequence is the one a device that stops answering needs: submit the
         * URB, let the device work on it for `wait_ms`, discard it with
         * USBDEVFS_DISCARDURB, and then reap it with USBDEVFS_REAPURBNDELAY in a
         * loop until `deadline_ms` runs out. A URB that is still pending when the
         * deadline runs out is reported through `pending` — the caller is expected to
         * close the descriptor, which cancels every URB it submitted.
         *
         * A URB that is still pending at the deadline is left to the KERNEL: the
         * caller is expected to close the descriptor, which cancels it. The URB and
         * its buffer are leaked on purpose in that case, because the kernel still
         * holds their pointers.
         * @param fd a descriptor from `gjsify_usb_open()`.
         * @param request_type the bmRequestType byte.
         * @param request the bRequest byte.
         * @param value the wValue field.
         * @param index the wIndex field.
         * @param out_data the data to send, or `null`   for a zeroed OUT stage.
         * @param wait_ms how long to wait between the submission and the discard, in   milliseconds.
         * @param deadline_ms how long to wait for the discarded URB to come back, in   milliseconds.
         * @returns 0 on success, -1 with `error` set.
         */
        function control_submit(
            fd: number,
            request_type: number,
            request: number,
            value: number,
            index: number,
            out_data: Uint8Array | string | null,
            wait_ms: number,
            deadline_ms: number,
        ): [number, number, boolean];

        function error_quark(): GLib.Quark;

        /**
         * Opens /dev/bus/usb/<bus>/<address> for reading and writing and returns the
         * file descriptor. The descriptor is NOT set to close-on-exec by the kernel's
         * usbfs driver in the usual way — the caller owns it and must pass it to
         * `gjsify_usb_close()` exactly once.
         * @param bus the bus number, as in /dev/bus/usb/BBB/DDD.
         * @param address the device address on that bus, as in the same path.
         * @returns the file descriptor, or -1 with `error` set.
         */
        function open(bus: number, address: number): number;

        /**
         * Releases an interface claimed with `gjsify_usb_claim_interface()`, so another
         * process can claim it.
         * @param fd a descriptor from `gjsify_usb_open()`.
         * @param _interface the interface number to release.
         * @returns 0 on success, -1 with `error` set.
         */
        function release_interface(fd: number, _interface: number): number;

        /**
         * Resets the device with USBDEVFS_RESET: it re-enumerates, so the interfaces
         * and addresses the caller had are gone and must be claimed again.
         * @param fd a descriptor from `gjsify_usb_open()`.
         * @returns 0 on success, -1 with `error` set.
         */
        function reset(fd: number): number;

        /**
         * Name of the imported GIR library
         * `see` https://gitlab.gnome.org/GNOME/gjs/-/blob/master/gi/ns.cpp#L188
         */
        const __name__: string;

        /**
         * Version of the imported GIR library
         * `see` https://gitlab.gnome.org/GNOME/gjs/-/blob/master/gi/ns.cpp#L189
         */
        const __version__: string;
    }

    export default GjsifyUsb;
}

declare module 'gi://GjsifyUsb' {
    import GjsifyUsb10 from 'gi://GjsifyUsb?version=1.0';
    export default GjsifyUsb10;
}
// END
