/* GjsifyUsb — raw Linux usbdevfs behind a GObject API, the backend of
 * @gjsify/webusb.
 *
 * WHY RAW usbdevfs AND NOT libusb. libusb's Linux backend refuses a control
 * transfer larger than MAX_CTRL_BUFFER_LENGTH (4096 bytes, in
 * libusb/os/linux_usbfs.c). A Nintendo Switch RCM wants a 0x7000-byte
 * GET_STATUS; an Apple DFU device wants a control transfer with a TIMEOUT,
 * which libusb's synchronous path cannot express on Linux. Chromium talks to
 * usbfs directly and works on both. So this library talks to /dev/bus/usb
 * itself: the ioctls are a stable kernel ABI, and nothing else is needed than
 * glibc and GLib.
 *
 * g-ir-scanner reads THIS FILE ONLY (see meson.build), so every annotation that
 * decides how GJS and node-gi see the API lives here, next to the declaration.
 *
 * The API speaks the raw USB vocabulary; the WebUSB vocabulary (devices,
 * configurations, interfaces, endpoints) lives in @gjsify/webusb, which reads
 * this library's primitives and the kernel's sysfs tree.
 */
#pragma once

#include <glib-object.h>
#include <gio/gio.h>

G_BEGIN_DECLS

/**
 * GJSIFY_USB_ERROR:
 *
 * Error domain for every function in this library. Errors in this domain are
 * from the #GjsifyUsbError enumeration.
 */
#define GJSIFY_USB_ERROR (gjsify_usb_error_quark())
GQuark gjsify_usb_error_quark(void);

/**
 * GjsifyUsbError:
 * @GJSIFY_USB_ERROR_FAILED: the syscall failed. The message carries errno's
 *   own text, and the code is recoverable from it.
 * @GJSIFY_USB_ERROR_INVALID_ARGUMENT: an argument was out of range (a
 *   negative length, a bad request type, an unopened descriptor).
 * @GJSIFY_USB_ERROR_TIMEOUT: the transfer did not finish within the caller's
 *   timeout.
 * @GJSIFY_USB_ERROR_NOT_SUPPORTED: the running kernel does not implement the
 *   ioctl this call needs.
 *
 * Error codes for %GJSIFY_USB_ERROR.
 */
typedef enum {
    GJSIFY_USB_ERROR_FAILED = 0,
    GJSIFY_USB_ERROR_INVALID_ARGUMENT,
    GJSIFY_USB_ERROR_TIMEOUT,
    GJSIFY_USB_ERROR_NOT_SUPPORTED,
} GjsifyUsbError;

/**
 * gjsify_usb_open:
 * @bus: the bus number, as in /dev/bus/usb/BBB/DDD.
 * @address: the device address on that bus, as in the same path.
 * @error: (out) (optional): return location for a #GError.
 *
 * Opens /dev/bus/usb/<bus>/<address> for reading and writing and returns the
 * file descriptor. The descriptor is NOT set to close-on-exec by the kernel's
 * usbfs driver in the usual way — the caller owns it and must pass it to
 * gjsify_usb_close() exactly once.
 *
 * Returns: the file descriptor, or -1 with @error set.
 */
int gjsify_usb_open(guint bus, guint address, GError **error);

/**
 * gjsify_usb_close:
 * @fd: a descriptor from gjsify_usb_open().
 *
 * Closes the descriptor. Safe to call with -1, which is what the caller's
 * error path usually holds.
 *
 * Returns: 0 on success, -1 with errno set.
 */
int gjsify_usb_close(int fd);

/**
 * gjsify_usb_claim_interface:
 * @fd: a descriptor from gjsify_usb_open().
 * @interface: the interface number to claim.
 * @error: (out) (optional): return location for a #GError.
 *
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
 *
 * Returns: 0 on success, -1 with @error set.
 */
int gjsify_usb_claim_interface(int fd, guint interface, GError **error);

/**
 * gjsify_usb_release_interface:
 * @fd: a descriptor from gjsify_usb_open().
 * @interface: the interface number to release.
 * @error: (out) (optional): return location for a #GError.
 *
 * Releases an interface claimed with gjsify_usb_claim_interface(), so another
 * process can claim it.
 *
 * Returns: 0 on success, -1 with @error set.
 */
int gjsify_usb_release_interface(int fd, guint interface, GError **error);

/**
 * gjsify_usb_control:
 * @fd: a descriptor from gjsify_usb_open().
 * @request_type: the bmRequestType byte: direction, type and recipient.
 * @request: the bRequest byte.
 * @value: the wValue field.
 * @index: the wIndex field.
 * @out_data: (nullable) (array length=out_length): the data to send, or %NULL
 *   for a transfer with no OUT stage.
 * @in_length: the number of bytes to read back.
 * @timeout_ms: the timeout in milliseconds; 0 means "wait forever".
 * @transferred: (out) (optional): the number of bytes actually transferred.
 * @error: (out) (optional): return location for a #GError.
 *
 * Performs a control transfer with USBDEVFS_CONTROL. The kernel performs the
 * whole transfer synchronously and applies @timeout_ms itself, so a device that
 * stops answering cannot wedge the caller.
 *
 * A transfer larger than 4096 bytes is FINE here: this library does not go
 * through libusb, and the kernel's usbfs control path has no such limit. That
 * is the whole reason this library exists (see the file header).
 *
 * Returns: (transfer full) (nullable): the bytes read back, or %NULL on a
 *   transfer that reads nothing. An error is always signalled through @error.
 */
GBytes *gjsify_usb_control(int fd,
                           guint8 request_type,
                           guint8 request,
                           guint16 value,
                           guint16 index,
                           const guint8 *out_data,
                           gsize out_length,
                           gsize in_length,
                           guint timeout_ms,
                           gsize *transferred,
                           GError **error);

/**
 * gjsify_usb_bulk:
 * @fd: a descriptor from gjsify_usb_open().
 * @endpoint: the endpoint address, including the direction bit.
 * @out_data: (nullable) (array length=out_length): the data to send, or %NULL
 *   for a transfer with no OUT stage.
 * @out_length: the number of bytes to send.
 * @in_length: the number of bytes to read back.
 * @timeout_ms: the timeout in milliseconds; 0 means "wait forever".
 * @transferred: (out) (optional): the number of bytes actually transferred.
 * @error: (out) (optional): return location for a #GError.
 *
 * Performs a bulk transfer with USBDEVFS_BULK. The endpoint's direction bit
 * decides the stage; @out_data of %NULL means the transfer only reads.
 *
 * Returns: (transfer full) (nullable): the bytes read back, or %NULL on a
 *   transfer that reads nothing. An error is always signalled through @error.
 */
GBytes *gjsify_usb_bulk(int fd,
                        guint8 endpoint,
                        const guint8 *out_data,
                        gsize out_length,
                        gsize in_length,
                        guint timeout_ms,
                        gsize *transferred,
                        GError **error);

/**
 * gjsify_usb_control_abort:
 * @fd: a descriptor from gjsify_usb_open().
 * @request_type: the bmRequestType byte.
 * @request: the bRequest byte.
 * @value: the wValue field.
 * @index: the wIndex field.
 * @in_length: the number of bytes the device would send if it answered.
 * @status: (out) (optional): the URB's status byte.
 * @actual_length: (out) (optional): the number of bytes the device sent before
 *   the transfer was discarded.
 * @error: (out) (optional): return location for a #GError.
 *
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
 *
 * Returns: 0 on success, -1 with @error set.
 */
int gjsify_usb_control_abort(int fd,
                              guint8 request_type,
                              guint8 request,
                              guint16 value,
                              guint16 index,
                              gsize in_length,
                              guint *status,
                              gsize *actual_length,
                              GError **error);

/**
 * gjsify_usb_control_submit:
 * @fd: a descriptor from gjsify_usb_open().
 * @request_type: the bmRequestType byte.
 * @request: the bRequest byte.
 * @value: the wValue field.
 * @index: the wIndex field.
 * @out_data: (nullable) (array length=out_length): the data to send, or %NULL
 *   for a transfer with no OUT stage.
 * @out_length: the number of bytes to send.
 * @fill: the byte the OUT stage is padded with; 0 means "no padding".
 * @wait_ms: how long to wait between the submission and the discard, in
 *   milliseconds.
 * @deadline_ms: how long to wait for the discarded URB to come back, in
 *   milliseconds.
 * @status: (out) (optional): the URB's status byte.
 * @pending: (out) (optional): whether the URB was still pending when the
 *   deadline ran out.
 * @error: (out) (optional): return location for a #GError.
 *
 * SUBMITS a control transfer as a URB, WAITS, and then THROWS IT AWAY — the
 * pattern a request whose reply never comes needs.
 *
 * The difference from gjsify_usb_control_abort() is the direction and the
 * data stage. This call submits a transfer the HOST SENDS: the OUT stage
 * carries @out_length bytes (padded with @fill when the data is shorter than
 * the length in the setup packet). gjsify_usb_control_abort() submits a
 * transfer the DEVICE sends, with no data stage at all.
 *
 * The sequence is the one a device that stops answering needs: submit the
 * URB, let the device work on it for @wait_ms, discard it with
 * USBDEVFS_DISCARDURB, and then reap it with USBDEVFS_REAPURBNDELAY in a
 * loop until @deadline_ms runs out. A URB that is still pending when the
 * deadline runs out is reported through @pending — the caller is expected to
 * close the descriptor, which cancels every URB it submitted.
 *
 * The data stage's LENGTH comes from the setup packet's wLength, and the
 * buffer handed to the kernel holds that many bytes. @out_length may be
 * shorter: the rest is padded with @fill.
 *
 * Returns: 0 on success, -1 with @error set.
 */
int gjsify_usb_control_submit(int fd,
                               guint8 request_type,
                               guint8 request,
                               guint16 value,
                               guint16 index,
                               const guint8 *out_data,
                               gsize out_length,
                               guint8 fill,
                               guint wait_ms,
                               guint deadline_ms,
                               guint *status,
                               gboolean *pending,
                               GError **error);

/**
 * gjsify_usb_reset:
 * @fd: a descriptor from gjsify_usb_open().
 * @error: (out) (optional): return location for a #GError.
 *
 * Resets the device with USBDEVFS_RESET: it re-enumerates, so the interfaces
 * and addresses the caller had are gone and must be claimed again.
 *
 * Returns: 0 on success, -1 with @error set.
 */
int gjsify_usb_reset(int fd, GError **error);

/**
 * gjsify_usb_clear_halt:
 * @fd: a descriptor from gjsify_usb_open().
 * @endpoint: the endpoint whose halt condition to clear.
 * @error: (out) (optional): return location for a #GError.
 *
 * Clears a stalled endpoint's halt condition with USBDEVFS_CLEAR_HALT, so the
 * next transfer on it is attempted instead of failing immediately.
 *
 * Returns: 0 on success, -1 with @error set.
 */
int gjsify_usb_clear_halt(int fd, guint8 endpoint, GError **error);

G_END_DECLS
