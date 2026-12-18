/* usb-lifecycle — the hardware-free half of @gjsify/webusb-native.
 *
 * There is no USB device on a CI runner, and a test that needs one would be
 * red everywhere except a desk with hardware attached. So this test proves
 * what CAN be proved without one:
 *
 *   1. Every entry point answers with a GError, not a crash, when it is given
 *      something it cannot use: a closed descriptor, a bus that does not
 *      exist, a length that contradicts its data.
 *   2. The error DOMAIN is the library's own, and the code says which of the
 *      three conditions happened.
 *   3. Opening a bus/address that does not exist fails with the kernel's own
 *      reason (ENOENT), not with a made-up message.
 *
 * What it deliberately does NOT claim: that a transfer works. Only hardware
 * can say that, and the README names the devices this was measured against.
 */

#include "gjsify-usb.h"

#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

static int failures = 0;

static void check(int condition, const char *what) {
    if (condition) {
        printf("ok   - %s\n", what);
    } else {
        printf("FAIL - %s\n", what);
        failures++;
    }
}

/* The domain is the library's own, and the code is one of the three the
 * header documents. */
static void check_error(const GError *error, GjsifyUsbError expected, const char *what) {
    if (error == NULL) {
        printf("FAIL - %s: no error was set\n", what);
        failures++;
        return;
    }
    if (error->domain != GJSIFY_USB_ERROR) {
        printf("FAIL - %s: error domain is %s, not GJSIFY_USB_ERROR\n", what, g_quark_to_string(error->domain));
        failures++;
        return;
    }
    if (error->code != expected) {
        printf("FAIL - %s: error code is %d, expected %d\n", what, error->code, expected);
        failures++;
        return;
    }
    printf("ok   - %s (%s)\n", what, error->message);
}

int main(void) {
    GError *error = NULL;
    int fd;

    printf("# usb-lifecycle: the hardware-free contract of GjsifyUsb\n");

    /* --- open: a bus/address that does not exist --------------------------- */
    /* Bus 255, address 255 is above every bus on a normal host; the kernel
     * has no such node, so the open fails with ENOENT. The message must name
     * the kernel's reason rather than invent one. */
    fd = gjsify_usb_open(255, 255, &error);
    check(fd < 0, "opening a bus that does not exist fails");
    check_error(error, GJSIFY_USB_ERROR_FAILED, "the open error carries the kernel's reason");
    if (error != NULL) {
        check(strstr(error->message, "No such file") != NULL,
              "the open error names ENOENT's own text");
    }
    g_clear_error(&error);

    /* --- open: an out-of-range bus/address --------------------------------- */
    fd = gjsify_usb_open(1000, 1, &error);
    check(fd < 0, "opening a bus number above 999 fails");
    check_error(error, GJSIFY_USB_ERROR_INVALID_ARGUMENT, "the range error is INVALID_ARGUMENT");
    g_clear_error(&error);

    /* --- close: -1 is the caller's error path, and it must not crash ------- */
    check(gjsify_usb_close(-1) != 0, "closing -1 fails instead of crashing");

    /* --- every entry point refuses a closed descriptor --------------------- */
    {
        int closed[2];
        closed[0] = open("/dev/null", O_RDONLY);
        closed[1] = dup(closed[0]);
        close(closed[0]);
        close(closed[1]);
        /* closed[1] is now a stale descriptor: the ioctls fail with EBADF. */

        check(gjsify_usb_claim_interface(closed[1], 0, &error) < 0,
              "claiming an interface on a closed descriptor fails");
        check_error(error, GJSIFY_USB_ERROR_FAILED, "the claim error carries EBADF");
        g_clear_error(&error);

        check(gjsify_usb_release_interface(closed[1], 0, &error) < 0,
              "releasing an interface on a closed descriptor fails");
        g_clear_error(&error);

        check(gjsify_usb_control(closed[1], 0x80, 0, 0, 0, NULL, 0, 8, 100, NULL, &error) == NULL,
              "a control transfer on a closed descriptor fails");
        check_error(error, GJSIFY_USB_ERROR_FAILED, "the control error carries EBADF");
        g_clear_error(&error);

        check(gjsify_usb_bulk(closed[1], 0x81, NULL, 0, 8, 100, NULL, &error) == NULL,
              "a bulk transfer on a closed descriptor fails");
        g_clear_error(&error);

        check(gjsify_usb_control_abort(closed[1], 0x80, 0, 0, 0, 8, NULL, NULL, &error) < 0,
              "an aborted control transfer on a closed descriptor fails");
        g_clear_error(&error);

        check(gjsify_usb_reset(closed[1], &error) < 0,
              "a reset on a closed descriptor fails");
        g_clear_error(&error);

        check(gjsify_usb_clear_halt(closed[1], 0x81, &error) < 0,
              "clearing a halt on a closed descriptor fails");
        g_clear_error(&error);
    }

    /* --- a negative descriptor is an argument error, not a syscall error --- */
    check(gjsify_usb_claim_interface(-1, 0, &error) < 0,
          "claiming on a negative descriptor fails");
    check_error(error, GJSIFY_USB_ERROR_INVALID_ARGUMENT, "the negative descriptor is INVALID_ARGUMENT");
    g_clear_error(&error);

    /* --- a length without data is an argument error ------------------------ */
    {
        int fd2 = open("/dev/null", O_RDWR);
        check(gjsify_usb_control(fd2, 0x80, 0, 0, 0, NULL, 4, 0, 100, NULL, &error) == NULL,
              "a control transfer with a length but no data fails");
        check_error(error, GJSIFY_USB_ERROR_INVALID_ARGUMENT, "the missing data is INVALID_ARGUMENT");
        g_clear_error(&error);

        check(gjsify_usb_bulk(fd2, 0x81, NULL, 4, 0, 100, NULL, &error) == NULL,
              "a bulk transfer with a length but no data fails");
        check_error(error, GJSIFY_USB_ERROR_INVALID_ARGUMENT, "the missing data is INVALID_ARGUMENT");
        g_clear_error(&error);
        close(fd2);
    }

    if (failures > 0) {
        printf("\n%d check(s) failed\n", failures);
        return 1;
    }
    printf("\nall checks passed\n");
    return 0;
}
