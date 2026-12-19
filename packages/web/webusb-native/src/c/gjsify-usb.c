/* GjsifyUsb — implementation. The API contract, with every annotation, is in
 * gjsify-usb.h; this file explains only what the header cannot.
 *
 * The kernel's usbfs ABI is a set of ioctls on /dev/bus/usb/<bus>/<address>.
 * Nothing here allocates a device model, keeps a device list, or polls for
 * hotplug: @gjsify/webusb reads the kernel's sysfs tree for that. This
 * library is the TRANSPORT — the half that can talk to a device once a caller
 * has one.
 */

/* O_CLOEXEC is a POSIX.2008 extension, and glibc hides it behind a feature
 * macro unless one is asked for. The library is C11 with no GNU extensions,
 * so the macro is asked for HERE — before any system header, which is where
 * glibc reads it. */
#ifndef _POSIX_C_SOURCE
#define _POSIX_C_SOURCE 200809L
#endif

#include "gjsify-usb.h"

#include <errno.h>
#include <fcntl.h>
#include <linux/usbdevice_fs.h>
#include <stdio.h>
#include <string.h>
#include <sys/ioctl.h>
#include <unistd.h>

G_DEFINE_QUARK(gjsify-usb-error-quark, gjsify_usb_error)

/* The kernel's usbfs path. The bus and address are the directory names. */
#define USBDEVFS_PATH_FORMAT "/dev/bus/usb/%03u/%03u"

/* The one thing a caller can get wrong that the kernel cannot tell us: a
 * timeout of 0 means "wait forever" in usbfs, which is also what a caller who
 * passes 0 by accident gets. We keep the kernel's meaning and document it. */

/* EINVAL from a usbfs ioctl usually means the kernel does not implement it
 * (an old kernel, or a CONFIG_USB_DEVICEFS that is off). ENOTTY means the file
 * is not a usbfs node at all. Both are "this host cannot do that", which is a
 * different thing from "the device refused". */
static void set_error(GError **error, int err, const char *what) {
    if (err == EINVAL || err == ENOTTY || err == ENOSYS) {
        g_set_error(error, GJSIFY_USB_ERROR, GJSIFY_USB_ERROR_NOT_SUPPORTED,
                    "%s is not supported by this kernel: %s", what, g_strerror(err));
    } else if (err == ETIMEDOUT) {
        g_set_error(error, GJSIFY_USB_ERROR, GJSIFY_USB_ERROR_TIMEOUT,
                    "%s timed out", what);
    } else {
        g_set_error(error, GJSIFY_USB_ERROR, GJSIFY_USB_ERROR_FAILED,
                    "%s failed: %s", what, g_strerror(err));
    }
}

/* The descriptor must be one of ours. A caller that passes a socket or a
 * closed descriptor gets EBADF from the ioctl, which is already the right
 * answer, so there is nothing to check beyond "not -1". */
static gboolean check_fd(int fd, GError **error) {
    if (fd < 0) {
        g_set_error(error, GJSIFY_USB_ERROR, GJSIFY_USB_ERROR_INVALID_ARGUMENT,
                    "the file descriptor is not open");
        return FALSE;
    }
    return TRUE;
}

int gjsify_usb_open(guint bus, guint address, GError **error) {
    char path[64];
    int fd;

    /* The kernel's own path format is %03u/%03u; a bus or address beyond the
     * three digits would be a different device than the caller means. */
    if (bus > 999 || address > 999) {
        g_set_error(error, GJSIFY_USB_ERROR, GJSIFY_USB_ERROR_INVALID_ARGUMENT,
                    "bus %u and address %u must each be below 1000", bus, address);
        return -1;
    }

    g_snprintf(path, sizeof(path), USBDEVFS_PATH_FORMAT, bus, address);
    fd = open(path, O_RDWR | O_CLOEXEC);
    if (fd < 0) {
        set_error(error, errno, "opening the USB device");
        return -1;
    }
    return fd;
}

int gjsify_usb_close(int fd) {
    /* close(2) must not be retried on EINTR: on Linux the descriptor is
     * released regardless, and a retry would close an unrelated one. */
    return close(fd);
}

/* USBDEVFS_CLAIMINTERFACE takes the interface number by VALUE (the ioctl's
 * argument), not in a struct. */
static int claim_once(int fd, guint interface) {
    return ioctl(fd, USBDEVFS_CLAIMINTERFACE, &interface);
}

int gjsify_usb_claim_interface(int fd, guint interface, GError **error) {
    int err;

    if (!check_fd(fd, error)) return -1;

    if (claim_once(fd, interface) == 0) return 0;
    err = errno;

    if (err != EBUSY) {
        set_error(error, err, "claiming the USB interface");
        return -1;
    }

    /* EBUSY: somebody else holds the interface. USBDEVFS_DISCONNECT is the
     * only way to take it — the kernel then treats the device as unplugged
     * for every driver EXCEPT the one that issues the disconnect, and the
     * claim goes through. The disconnect names ONE interface; the kernel's
     * implementation takes the interface out of the device's claimed set and
     * binds it to the calling process.
     *
     * USBDEVFS_DISCONNECT takes no argument, so it disconnects the WHOLE
     * device for other drivers, and the interface we want is then claimable.
     * That is the documented behaviour of the ioctl and the reason a retry
     * can succeed.
     */
    if (ioctl(fd, USBDEVFS_DISCONNECT) < 0) {
        set_error(error, errno, "disconnecting the USB device for a busy interface");
        return -1;
    }

    if (claim_once(fd, interface) == 0) return 0;
    err = errno;

    /* A second EBUSY means the interface is in use by something the disconnect
     * did not release. Retrying would not change that, so it is an error. */
    set_error(error, err, "claiming the USB interface after disconnecting the device");
    return -1;
}

int gjsify_usb_release_interface(int fd, guint interface, GError **error) {
    if (!check_fd(fd, error)) return -1;
    if (ioctl(fd, USBDEVFS_RELEASEINTERFACE, &interface) < 0) {
        set_error(error, errno, "releasing the USB interface");
        return -1;
    }
    return 0;
}

/* The synchronous control transfer. The kernel's usbfs control handler copies
 * into a fixed buffer of the requested length, so the transfer is limited by
 * the DEVICE's max packet size and the kernel's page allocation — but NOT by
 * libusb's 4096-byte cap, because libusb's cap is libusb's own. */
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
                           GError **error) {
    struct usbdevfs_ctrltransfer ctrl;
    guint8 *buffer = NULL;
    gsize length;

    if (!check_fd(fd, error)) return NULL;

    if (out_data == NULL && out_length > 0) {
        g_set_error(error, GJSIFY_USB_ERROR, GJSIFY_USB_ERROR_INVALID_ARGUMENT,
                    "the OUT stage has %" G_GSIZE_FORMAT " bytes but no data", out_length);
        return NULL;
    }

    /* One buffer serves both stages: the OUT bytes go in first, the kernel
     * overwrites them with the IN bytes. The length is the LARGER of the two,
     * because a control transfer's two stages share one wLength. */
    length = MAX(out_length, in_length);
    if (length > 0) {
        buffer = g_malloc(length);
        if (out_length > 0) memcpy(buffer, out_data, out_length);
    }

    memset(&ctrl, 0, sizeof(ctrl));
    ctrl.bRequestType = request_type;
    ctrl.bRequest = request;
    ctrl.wValue = value;
    ctrl.wIndex = index;
    ctrl.wLength = (guint16)length;
    ctrl.timeout = timeout_ms;
    ctrl.data = buffer;

    if (ioctl(fd, USBDEVFS_CONTROL, &ctrl) < 0) {
        int err = errno;
        g_free(buffer);
        set_error(error, err, "the USB control transfer");
        return NULL;
    }

    if (transferred != NULL) *transferred = ctrl.wLength;

    if (in_length == 0) {
        g_free(buffer);
        return NULL;
    }

    /* The kernel reports what it actually moved in wLength; the caller asked
     * for in_length. */
    {
        gsize got = MIN((gsize)ctrl.wLength, in_length);
        GBytes *result = g_bytes_new(buffer, got);
        g_free(buffer);
        return result;
    }
}

GBytes *gjsify_usb_bulk(int fd,
                        guint8 endpoint,
                        const guint8 *out_data,
                        gsize out_length,
                        gsize in_length,
                        guint timeout_ms,
                        gsize *transferred,
                        GError **error) {
    struct usbdevfs_bulktransfer bulk;
    guint8 *buffer = NULL;
    gsize length;

    if (!check_fd(fd, error)) return NULL;

    if (out_data == NULL && out_length > 0) {
        g_set_error(error, GJSIFY_USB_ERROR, GJSIFY_USB_ERROR_INVALID_ARGUMENT,
                    "the OUT stage has %" G_GSIZE_FORMAT " bytes but no data", out_length);
        return NULL;
    }

    length = MAX(out_length, in_length);
    if (length > 0) {
        buffer = g_malloc(length);
        if (out_length > 0) memcpy(buffer, out_data, out_length);
    }

    memset(&bulk, 0, sizeof(bulk));
    bulk.ep = endpoint;
    bulk.len = (unsigned int)length;
    bulk.timeout = timeout_ms;
    bulk.data = buffer;

    if (ioctl(fd, USBDEVFS_BULK, &bulk) < 0) {
        int err = errno;
        g_free(buffer);
        set_error(error, err, "the USB bulk transfer");
        return NULL;
    }

    if (transferred != NULL) *transferred = bulk.len;

    if (in_length == 0) {
        g_free(buffer);
        return NULL;
    }

    {
        gsize got = MIN((gsize)bulk.len, in_length);
        GBytes *result = g_bytes_new(buffer, got);
        g_free(buffer);
        return result;
    }
}

/* The asynchronous control transfer, submitted and then abandoned.
 *
 * THE LAYOUT MATTERS. struct usbdevfs_urb carries POINTERS, so its size
 * differs between a 32-bit and a 64-bit host, and the ioctl's request number
 * is derived from that size (_IOR encodes it). This file is compiled for the
 * host it runs on, so the plain USBDEVFS_SUBMITURB with the plain struct is
 * the right pair HERE — the kernel and this code agree on the layout. The
 * USBDEVFS_*32 variants exist for a 32-BIT PROCESS on a 64-bit kernel, which
 * is a different ABI, and the kernel picks it by the caller's personality.
 *
 * The URB's buffer is a ZERO-LENGTH buffer: the point is to make the device
 * send its data into a buffer that is too small, so the kernel reports the
 * overflow in actual_length instead of failing the transfer outright. */
int gjsify_usb_control_abort(int fd,
                              guint8 request_type,
                              guint8 request,
                              guint16 value,
                              guint16 index,
                              gsize in_length,
                              guint *status,
                              gsize *actual_length,
                              GError **error) {
    struct usbdevfs_urb urb;
    guint8 *buffer;
    void *reaped;

    if (!check_fd(fd, error)) return -1;

    /* THE SETUP PACKET, then the data stage, in ONE buffer. The kernel's
     * usbfs reads the first eight bytes as the SETUP packet and the rest as
     * the data stage. The data stage is in_length zeroed bytes: the RCM
     * trigger needs the FULL oversized buffer, the device copies wLength
     * bytes towards it. A zero-length data stage does not trigger anything
     * (proven against the working Python implementation on hardware). */
    buffer = g_malloc0(8 + in_length);
    buffer[0] = request_type;
    buffer[1] = request;
    buffer[2] = (guint8)(value & 0xff);
    buffer[3] = (guint8)((value >> 8) & 0xff);
    buffer[4] = (guint8)(index & 0xff);
    buffer[5] = (guint8)((index >> 8) & 0xff);
    buffer[6] = (guint8)(in_length & 0xff);
    buffer[7] = (guint8)((in_length >> 8) & 0xff);

    memset(&urb, 0, sizeof(urb));
    urb.type = USBDEVFS_URB_TYPE_CONTROL;
    urb.endpoint = 0; /* control transfers address endpoint 0 */
    urb.status = -1;
    urb.flags = 0;
    urb.buffer = buffer;
    urb.buffer_length = (int)(8 + in_length);
    urb.actual_length = 0;
    urb.start_frame = 0;
    urb.number_of_packets = 0;
    urb.error_count = 0;
    urb.signr = 0;
    urb.usercontext = &urb;
    /* iso_frame_desc is a FLEXIBLE ARRAY at the end of the struct: a control
     * URB carries no isochronous packets, and the kernel reads the URB's
     * size (which the ioctl's request number encodes) to know how many
     * packets follow. Zero packets is sizeof(struct usbdevfs_urb), so the
     * zeroed struct is already the right shape — the field is left alone
     * rather than pointed at a stack array, which a flexible array member
     * cannot be. */

    if (ioctl(fd, USBDEVFS_SUBMITURB, &urb) < 0) {
        int err = errno;
        g_free(buffer);
        set_error(error, err, "submitting the USB control URB");
        return -1;
    }

    /* Now the URB is the kernel's. Two steps, in this order:
     *
     * 1. DISCARDURB throws the URB away. The kernel then completes it with
     *    -ECONNRESET, and the data the device sent is DISCARDED — which is
     *    the point: the caller wants the LENGTH, not the bytes. The ioctl
     *    takes no argument; the kernel uses the calling process's URB list.
     *
     * 2. REAPURB waits for a completed URB and hands it back. It BLOCKS.
     *    There is no timeout in usbfs's asynchronous path, so a device that
     *    never answers blocks this call forever. That is a property of the
     *    kernel's API, not of this library, and it is why the caller of
     *    gjsify_usb_control_abort() has to be a device it knows answers.
     */
    if (ioctl(fd, USBDEVFS_DISCARDURB, &urb) < 0 && errno != EINVAL && errno != ENOENT) {
        int err = errno;
        set_error(error, err, "discarding the USB control URB");
        return -1;
    }

    reaped = NULL;
    if (ioctl(fd, USBDEVFS_REAPURB, &reaped) < 0) {
        int err = errno;
        set_error(error, err, "reaping the USB control URB");
        return -1;
    }

    /* REAPURB hands back a POINTER to the URB, not the URB. The kernel keeps
     * the URB alive until it is reaped; the pointer it returns is the one
     * the submission used, so the buffer to free is THIS buffer. */
    if (status != NULL) *status = (guint)((struct usbdevfs_urb *)reaped)->status;
    if (actual_length != NULL) {
        *actual_length = (gsize)(((struct usbdevfs_urb *)reaped)->actual_length);
    }

    g_free(buffer);
    return 0;
}

/* The asynchronous control transfer the HOST sends, waited for and then
 * thrown away.
 *
 * The DIFFERENCE from gjsify_usb_control_abort() is the direction and the
 * data stage: this one submits a transfer with an OUT stage, the other one
 * submits a transfer with no stage at all. Both throw the URB away; this one
 * waits BEFORE throwing it away, because the point is to let the device work
 * on a request it will never finish answering.
 *
 * The data stage's LENGTH comes from the setup packet's wLength — the kernel
 * reads it from there — and the buffer holds that many bytes. @out_length may
 * be shorter, and the rest is padded with @fill. */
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
                               GError **error) {
    struct usbdevfs_urb urb;
    guint8 *buffer;
    gsize stage_length;
    void *reaped;
    gint64 deadline;

    if (!check_fd(fd, error)) return -1;

    /* The wLength in the setup packet IS the data stage's length. The caller
     * gives the data it has, and the padding fills the rest — the device
     * copies wLength bytes towards the buffer, so the buffer must hold them
     * all. A length of zero means no data stage at all. */
    stage_length = out_length;
    buffer = g_malloc0(8 + stage_length);
    buffer[0] = request_type;
    buffer[1] = request;
    buffer[2] = (guint8)(value & 0xff);
    buffer[3] = (guint8)((value >> 8) & 0xff);
    buffer[4] = (guint8)(index & 0xff);
    buffer[5] = (guint8)((index >> 8) & 0xff);
    buffer[6] = (guint8)(stage_length & 0xff);
    buffer[7] = (guint8)((stage_length >> 8) & 0xff);
    if (stage_length > 0) {
        if (out_data != NULL) {
            memcpy(buffer + 8, out_data, out_length < stage_length ? out_length : stage_length);
        }
        /* The padding. A device that reads the whole stage sees a pattern it
         * recognises; the pattern's byte is the caller's choice. */
        if (fill != 0 && out_data == NULL) {
            memset(buffer + 8, fill, stage_length);
        } else if (fill != 0 && out_length < stage_length) {
            memset(buffer + 8 + out_length, fill, stage_length - out_length);
        }
    }

    memset(&urb, 0, sizeof(urb));
    urb.type = USBDEVFS_URB_TYPE_CONTROL;
    urb.endpoint = 0; /* control transfers address endpoint 0 */
    urb.status = -1;
    urb.flags = 0;
    urb.buffer = buffer;
    urb.buffer_length = (int)(8 + stage_length);
    urb.actual_length = 0;
    urb.start_frame = 0;
    urb.number_of_packets = 0;
    urb.error_count = 0;
    urb.signr = 0;
    urb.usercontext = &urb;

    if (ioctl(fd, USBDEVFS_SUBMITURB, &urb) < 0) {
        int err = errno;
        g_free(buffer);
        set_error(error, err, "submitting the USB control URB");
        return -1;
    }

    /* The wait. The device needs these milliseconds to get into the state the
     * caller is after; the URB is the kernel's in the meantime. */
    if (wait_ms > 0) g_usleep((gulong)wait_ms * 1000);

    /* Now throw it away. The kernel completes it with -ECONNRESET and the
     * data is DISCARDED — which is the point: the caller wants the request
     * to have been made and the device to be left in the overflow, not the
     * answer. */
    if (ioctl(fd, USBDEVFS_DISCARDURB, &urb) < 0 && errno != EINVAL && errno != ENOENT) {
        int err = errno;
        g_free(buffer);
        set_error(error, err, "discarding the USB control URB");
        return -1;
    }

    /* The reap. REAPURBNDELAY does NOT block: it hands back the pointer when
     * a URB is done and fails with EAGAIN when none is. A device that never
     * answers leaves the URB pending forever, so the wait has a deadline —
     * and a URB that is still pending at the deadline is reported through
     * @pending, because the caller's next move is to close the descriptor,
     * which cancels every URB it submitted. */
    deadline = g_get_monotonic_time() + (gint64)deadline_ms * 1000;
    reaped = NULL;
    for (;;) {
        if (ioctl(fd, USBDEVFS_REAPURBNDELAY, &reaped) < 0) {
            if (errno == EAGAIN) {
                if (g_get_monotonic_time() >= deadline) {
                    if (pending != NULL) *pending = TRUE;
                    if (status != NULL) *status = ECONNRESET;
                    g_free(buffer);
                    return 0;
                }
                g_usleep(10000); /* 10 ms between the tries */
                continue;
            }
            {
                int err = errno;
                g_free(buffer);
                set_error(error, err, "reaping the USB control URB");
                return -1;
            }
        }
        break;
    }

    if (status != NULL) *status = (guint)((struct usbdevfs_urb *)reaped)->status;
    if (pending != NULL) *pending = FALSE;

    g_free(buffer);
    return 0;
}

int gjsify_usb_reset(int fd, GError **error) {
    if (!check_fd(fd, error)) return -1;
    if (ioctl(fd, USBDEVFS_RESET) < 0) {
        set_error(error, errno, "resetting the USB device");
        return -1;
    }
    return 0;
}

int gjsify_usb_clear_halt(int fd, guint8 endpoint, GError **error) {
    unsigned int ep = endpoint;

    if (!check_fd(fd, error)) return -1;
    if (ioctl(fd, USBDEVFS_CLEAR_HALT, &ep) < 0) {
        set_error(error, errno, "clearing the USB endpoint halt condition");
        return -1;
    }
    return 0;
}
