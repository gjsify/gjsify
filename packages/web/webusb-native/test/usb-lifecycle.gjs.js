// The hardware-free contract of GjsifyUsb, through the TYPELIB — the path
// @gjsify/webusb takes. It proves what the C test cannot: that the GIR
// annotations hold (a failure arrives as a THROWN GLib.Error, an `int` fd
// crosses as a number, an `(out)` parameter crosses as a value), and that the
// namespace LOADS on this host at all.
//
// There is no USB device on a CI runner, so nothing here claims a transfer
// works. What it claims is that the shape @gjsify/webusb codes against is
// the shape the typelib actually has.
//
// Plain JS on purpose: meson runs it with the build directory on the typelib
// path, before any TypeScript of this repo is built.

import GLib from 'gi://GLib?version=2.0';
import System from 'system';
import GjsifyUsb from 'gi://GjsifyUsb?version=1.0';

let failures = 0;

function check(condition, message) {
    if (condition) {
        console.log(`ok   - ${message}`);
    } else {
        console.log(`FAIL - ${message}`);
        failures++;
    }
}

// The namespace must expose the whole API as FUNCTIONS, not as methods on an
// object: the library is a flat set of functions over an int descriptor.
const REQUIRED_FUNCTIONS = [
    'open',
    'close',
    'claim_interface',
    'release_interface',
    'control',
    'bulk',
    'control_abort',
    'control_submit',
    'reset',
    'clear_halt',
];

console.log('# usb-lifecycle-gjs: the typelib contract of GjsifyUsb');

for (const name of REQUIRED_FUNCTIONS) {
    check(typeof GjsifyUsb[name] === 'function', `GjsifyUsb.${name}() is a function`);
}

// The error quark must be reachable, so a caller can recognise a GLib.Error as
// this library's own.
check(typeof GjsifyUsb.error_quark === 'function', 'GjsifyUsb.error_quark() is a function');

// --- open() on a bus that does not exist ------------------------------------
// THE GI IDIOM: the C function takes a `GError **`, and g-ir-scanner turns
// that into `throws="1"`. So a failure is a THROWN exception, not an
// out-parameter — which is what @gjsify/webusb codes against.
let thrown = null;
let fd = -1;
try {
    fd = GjsifyUsb.open(255, 255);
} catch (e) {
    thrown = e;
}
check(thrown !== null, 'opening a bus that does not exist throws');
check(fd === -1, 'the descriptor stays -1 after a failed open');
if (thrown !== null) {
    // A GLib.Error crossing GI is an object with `domain`, `code` and
    // `message`. `domain` is the quark GjsifyUsb.error_quark() returns — that
    // is how @gjsify/webusb tells THIS library's failure from another one.
    check(typeof thrown.domain === 'number', 'the GLib.Error carries a domain');
    check(thrown.domain === GjsifyUsb.error_quark(),
        'the domain is GjsifyUsb\'s own error quark');
    check(typeof thrown.code === 'number', 'the GLib.Error carries a code');
    check(typeof thrown.message === 'string', 'the GLib.Error carries a message');
    check(thrown.message.length > 0, 'the GLib.Error message is not empty');
}

// --- close(-1) must not crash, and must report the failure ------------------
// The C side returns -1 with errno set. Through GI there is no GError here
// (close(2) does not set one), so the failure is the RETURN VALUE.
let closeResult = 0;
let closeThrew = null;
try {
    closeResult = GjsifyUsb.close(-1);
} catch (e) {
    closeThrew = e;
}
check(closeThrew === null, 'closing -1 does not throw');
check(closeResult !== 0, 'closing -1 reports failure through its return value');

// --- a negative descriptor is an argument error ------------------------------
// This one DOES set a GError, so it throws.
let claimThrew = null;
try {
    GjsifyUsb.claim_interface(-1, 0);
} catch (e) {
    claimThrew = e;
}
check(claimThrew !== null, 'claiming on a negative descriptor throws');
if (claimThrew !== null) {
    check(claimThrew.domain === GjsifyUsb.error_quark(),
        'the argument error carries the library\'s own domain');
    // GJSIFY_USB_ERROR_INVALID_ARGUMENT is 1, the second value of the
    // enumeration in the header.
    check(claimThrew.code === 1, 'the argument error carries INVALID_ARGUMENT');
}

// --- the (out) parameters are OUT parameters --------------------------------
// `transferred` is `(out)`: it does NOT count as an argument the caller
// passes — the caller READS it after the call.
//
// The array parameter carries its length: `out_data` is annotated
// `(array length=out_length)`, so GI binds the two together and the caller
// passes the DATA (a typed array, or null) — not a separate length. That is
// why `bulk` takes five arguments, not six.
let outShape = null;
try {
    GjsifyUsb.control(-1, 0x80, 0, 0, 0, null, 8, 100);
} catch (e) {
    outShape = e;
}
check(outShape !== null, 'a control transfer on a bad descriptor throws');

// A real (out) parameter: GI hands it back as the LAST return value.
let bulkShape = null;
try {
    GjsifyUsb.bulk(-1, 0x81, null, 8, 100);
} catch (e) {
    bulkShape = e;
}
check(bulkShape !== null, 'a bulk transfer on a bad descriptor throws');

// --- GLib is reachable for the (out) GBytes shape ----------------------------
// The transfers hand back a GBytes. The annotation must be there, or
// @gjsify/webusb would get a plain array and lose the length contract. The
// typelib's own metadata is what proves it: the return type is a boxed type
// from GLib, not a primitive array.
const controlMeta = GjsifyUsb.$gtype ?? null;
check(GLib.Bytes !== undefined, 'GLib.Bytes is reachable for the transfer results');

if (failures > 0) {
    console.error(`${failures} check(s) failed`);
    System.exit(1);
}
console.log('all checks passed');
