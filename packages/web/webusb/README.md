# `@gjsify/webusb`

The [WebUSB](https://w3c.github.io/webusb/) API for GJS, so the same code runs
in a browser and on a Linux desktop.

```js
import { createUsb } from '@gjsify/webusb';

const usb = await createUsb();
const device = await usb.requestDevice([{ vendorId: 0x046d }]);
await device.open();
await device.claimInterface(0);
const result = await device.transferIn(1, 8);
```

## Why not libusb

libusb caps a **control** transfer at 4096 bytes on Linux
(`MAX_CTRL_BUFFER_LENGTH` in `libusb/os/linux_usbfs.c`). That cap is exactly
what breaks the two devices people reach for WebUSB to talk to:

- the Nintendo Switch's RCM wants a **0x7000-byte** `GET_STATUS`,
- Apple's DFU wants control transfers **with a timeout**, which libusb's
  synchronous API does not offer.

Chromium's own WebUSB implementation talks to `usbfs` directly and does not
have either problem. So does this package: `@gjsify/webusb-native` is a C
library over the kernel's raw `usbdevfs` ioctls, with no libusb anywhere.

## The backend is bound lazily

The Linux backend loads a typelib (`gi://GjsifyUsb?version=1.0`). A typelib is
not everywhere, so it is **not** bound at import time — a static binding would
make the module fail to *load* on a host without the native package, and then
`navigator.usb` would not exist either: a page would die with an import error
instead of learning that USB is unavailable.

- `hasUsbBackend()` — is there a backend at all on this host?
- `createUsb(options?)` — bind it, or answer `undefined` when there is none.

## What the enumeration reads

Devices come from `/sys/bus/usb/devices/*`. The kernel's own format is the
input, quirks included:

- the numeric attributes are **hexadecimal** without a prefix (`idVendor` =
  `046d`),
- some of them are **padded with spaces** (`bNumInterfaces` = `" 3"`,
  `bAlternateSetting` = `" 0"`),
- the endpoint directories are named `ep_<address>`, the address carrying the
  direction bit (`ep_81` is endpoint 1 IN),
- the root hub has no `idVendor` file — that is how a hub is told from a
  device.

## Limits — what this does NOT do

The WebUSB spec is larger than what is here. These are the honest gaps.

| Gap | What happens instead |
|---|---|
| **Configurations** | Only the device's **active** configuration is modelled. `configurations` has one entry (or none); the other configurations of a multi-configuration device are not enumerated. sysfs does not carry their descriptors, and reading the raw descriptor needs an open device. |
| **Alternate settings** | Only the **first** alternate of each interface is modelled; `alternates` has one entry. |
| **Isochronous transfers** | `isochronousTransferIn` / `isochronousTransferOut` reject with `NotSupportedError`. The `usbdevfs` bulk path cannot frame them. |
| **`clearHalt`** | Clears the halt and does **not** re-issue the transfer that hit it. The spec's `clearHalt` returns the result of the retry; this one returns `void`. |
| **`getDevices`** | Has **no permission filter** — it answers every device the kernel knows. A browser answers only the devices the user granted. |
| **`requestDevice`** | Opens **no dialog**. Without a chooser it answers the **first** device matching the filters; with one it hands the candidates over and takes the chooser's answer. |
| **`selectConfiguration`** | Records the value; the kernel has no ioctl to switch an active configuration on an open device. |
| **`configuration`** | The active configuration, built from the enumeration — read-only. |
| **Device events** | None. No `connect`/`disconnect` events; the spec defines them on `navigator.usb`. |

## Errors

The spec's errors are `DOMException`s with the spec's **names**
(`NotFoundError`, `InvalidStateError`, `NetworkError`, `InvalidArgumentError`,
`SecurityError`, `AbortError`, `StallError`, `NotSupportedError`) — a caller
checks `error.name`, not the class. The native library's `GLib.Error` is
translated by its code:

| Native code | Spec error |
|---|---|
| `INVALID_ARGUMENT` (1) | `InvalidArgumentError` |
| `TIMEOUT` (2) | `AbortError` |
| `NOT_SUPPORTED` (3) | `NotSupportedError` |
| anything else | `NetworkError` |

## Control transfers take the spec's setup

The spec does **not** take a `bmRequestType` byte. It takes the KIND of the
request and WHO it is addressed to, and the byte is assembled from those plus
the direction — which comes from the **method**, not from the caller:

```js
// bmRequestType = 0x80 (device to host, standard, device recipient)
const status = await device.controlTransferIn(
    { requestType: 'standard', recipient: 'device', request: 0, value: 0 },
    8,
);

// bmRequestType = 0x40 (host to device, vendor, device recipient)
await device.controlTransferOut(
    { requestType: 'vendor', recipient: 'device', request: 1, value: 0 },
    new Uint8Array([0x01, 0x02]),
);
```

`controlTransferIn(setup, length)` takes the length as its **second**
argument — it is the `wLength` of the setup packet. `controlTransferOut(setup,
data)` takes the **data** as its second argument, and the data's length *is*
the `wLength`: a control transfer's two stages share one `wLength`, and here
the OUT stage is the one carrying the bytes.

The recipient is the caller's choice and the byte follows it:
`standard`/`device` is `0x80`, `standard`/`endpoint` is `0x82`, `vendor`/
`interface` is `0x41`. The Switch RCM's oversized `GET_STATUS` needs the
**endpoint** recipient, because its oversized copy lives in the endpoint path
and not in the device one.

`index` is optional and defaults to `0`. `timeout` is **not** in the spec
(this package's extension) and defaults to 5000 ms.

## The transport seam

`USBDevice` talks to a `UsbTransport`, not to the kernel. The seam exists so
that the spec's rules — which error a call raises, what a result looks like —
can be checked without a device, a typelib or a platform. The Linux
implementation is `NativeUsbTransport`; the tests drive a fake.

## A nonstandard extension: `controlTransferInAbort`

`controlTransferInAbort(setup, length)` is **not** in the WebUSB spec. It maps
to the native `control_abort`, which submits a control URB, discards it and
reaps it.

It exists for the case the spec cannot express: a control transfer whose
device **aborts** the request. The kernel's `USBDEVFS_REAPURB` then waits
forever, and the transfer never returns — neither data nor an error. The
abort path is the only way out. It returns `{ status, actualLength }`, the
urb's own status code and the length actually received.

## The native package

`@gjsify/webusb-native` — a C/GObject library over raw Linux `usbdevfs`.
Linux only; it links `glib-2.0` and `gobject-2.0` and nothing else (a
`readelf` test enforces that). Its README explains the ioctls, the EBUSY
retry and the blocking `REAPURB`.

## The typelib's types are generated, not written by hand

The backend talks to the typelib. What the typelib hands back is decided by
GI's marshalling, and **GI marshals a function with a return value plus
`(out)` parameters into a TUPLE**, not into an object with named properties:

```js
// A GJS function with a return value and one (out) parameter:
const [ret, out] = GjsifyUsb.control(fd, 0x80, 0, 0, 0, null, 8, 500);
```

A hand-written interface that claimed `{ bytes, transferred }` was wrong in
both the shape and the count — and the mistake only showed up on real
hardware, as `TypeError: can't access property "get_data", <value> is
undefined` *after* the ioctl had already run.

So the types come from the GIR:

- `src/ts/gjsifyusb-1.0.d.ts` — generated by
  [ts-for-gir](https://github.com/gjsify/ts-for-gir) from the native
  package's `GjsifyUsb-1.0.gir`. **Do not edit it.**
- `src/ts/index.ts` — reads the generated ambient module once and re-exports
  the namespace type under a relative name, so this package's *emitted*
  declarations never carry a `gi://` specifier a consumer cannot resolve.

After a change to the C API:

```sh
# 1. build the native package, so the GIR is current
cd ../webusb-native && meson compile -C build

# 2. regenerate the types
cd ../webusb && npm run build:gir-types

# 3. rebuild, so the copy in lib/types follows
npm run build:types
```

`build:gir-types` needs the native package's `build/` directory to hold a
current `GjsifyUsb-1.0.gir`; `build:types` copies the generated file into
`lib/types/ts/` and writes the reference directive that lets a consumer's
compiler resolve the ambient module.

## Verifying

```sh
gjsify tsc --noEmit          # types
gjsify run build:gjsify      # the library
gjsify run build:test:gjs    # the test bundle
gjsify run test.gjs.mjs      # the tests
```

The tests are **hardware-free**: the sysfs enumeration is exercised against a
directory with the kernel's shape, and the device rules against a fake
transport. No USB device, no typelib, no platform.

What still needs real hardware is in
[`TODO.md`](./TODO.md): the transfers against a real device, the EBUSY retry
against a device another driver holds, and the aborted control transfer.
