# @gjsify/webusb-native

Raw Linux **usbdevfs** behind a small C API — the backend of
[`@gjsify/webusb`](../webusb/README.md). Linux only.

## Why not libusb

libusb's Linux backend refuses a control transfer larger than
`MAX_CTRL_BUFFER_LENGTH` (4096 bytes, `libusb/os/linux_usbfs.c`), and its
synchronous path cannot express a control transfer **with a timeout**.

Two real devices need what libusb will not give:

- A **Nintendo Switch RCM** answers a GET_STATUS with **0x7000 bytes** where
  the caller wanted one status byte.
- An **Apple DFU** device wants a control transfer with a timeout, so a device
  that stops answering cannot wedge the caller.

Chromium talks to usbfs directly and works on both. So does this library:
the ioctls on `/dev/bus/usb/<bus>/<address>` are a stable kernel ABI, and
nothing is needed beyond glibc and GLib.

## The API

The GI namespace is `GjsifyUsb-1.0`. It is a flat set of functions over an
`int` descriptor — no object model, because there is nothing to model.

| exposed | backed by |
|---|---|
| `open(bus, address)` → fd | `open("/dev/bus/usb/%03u/%03u", O_RDWR \| O_CLOEXEC)` |
| `close(fd)` | `close(2)` |
| `claim_interface(fd, interface)` | `USBDEVFS_CLAIMINTERFACE`, with the EBUSY → `USBDEVFS_DISCONNECT` → retry-once path (see below) |
| `release_interface(fd, interface)` | `USBDEVFS_RELEASEINTERFACE` |
| `control(fd, request_type, request, value, index, out_data, in_length, timeout_ms)` → `GBytes` | `USBDEVFS_CONTROL` — **no 4096-byte cap** |
| `bulk(fd, endpoint, out_data, in_length, timeout_ms)` → `GBytes` | `USBDEVFS_BULK` |
| `control_abort(fd, request_type, request, value, index, in_length)` → status, actual_length | `USBDEVFS_SUBMITURB` (type CONTROL, endpoint 0) → `USBDEVFS_DISCARDURB` → `USBDEVFS_REAPURB` |
| `reset(fd)` | `USBDEVFS_RESET` |
| `clear_halt(fd, endpoint)` | `USBDEVFS_CLEAR_HALT` |

Every failure is a `GError` in the library's own domain
(`GJSIFY_USB_ERROR`), with the code saying which of the three conditions
happened: `FAILED` (the syscall failed — the message carries errno's own
text), `INVALID_ARGUMENT` (an argument was out of range), `TIMEOUT`,
`NOT_SUPPORTED` (this kernel does not implement the ioctl).

Through GI the `GError **` becomes `throws="1"`, so a JavaScript caller sees
a **thrown** `GLib.Error` — the idiom every GObject library uses.

## The things that are not obvious

- **The EBUSY → DISCONNECT → retry path.** `USBDEVFS_CLAIMINTERFACE` fails with
  `EBUSY` when another process holds the interface — a udev rule, a vendor
  daemon, a leftover libusb-based tool. The only way to take it is
  `USBDEVFS_DISCONNECT`, which tells the kernel to treat the device as
  unplugged for every driver *except* the one that issues it. The claim is
  then retried **once**; a second `EBUSY` is an error, because the interface
  is in use by something the disconnect did not release and retrying would not
  change that.

- **`control_abort` and the URB layout.** `struct usbdevfs_urb` carries
  **pointers**, so its size differs between a 32-bit and a 64-bit host and
  the ioctl's request number is derived from that size. The plain
  `USBDEVFS_SUBMITURB` with the plain struct is the right pair **on the host
  the library was compiled for** — the kernel and this code agree on the
  layout. The `USBDEVFS_*32` variants are a different ABI, for a 32-bit
  *process* on a 64-bit kernel, and the kernel picks them by the caller's
  personality.

- **The zero-length data stage.** `control_abort` submits the URB with a
  buffer that holds the eight setup bytes and **no room for data**. The
  device is told (through `wLength`) that it may send `in_length` bytes; the
  kernel reports the overflow in `actual_length` instead of failing the
  transfer the way the synchronous path does. That is the whole point of the
  call: the caller wants the LENGTH, not the bytes.

- **`USBDEVFS_REAPURB` blocks, and there is no timeout.** The asynchronous
  usbfs path has no timeout at all. A device that never answers blocks
  `control_abort` forever. That is a property of the kernel's API, and it is
  why the caller has to be a device that is known to answer.

- **Symbols.** Only `gjsify_usb_*` is exported. ELF has one flat symbol
  namespace, so an exported libc or GLib symbol here could interpose on the
  host's.

## Building

```sh
gjsify workspace @gjsify/webusb-native run build:prebuilds   # meson + stage-prebuild
```

The library links only `glib-2.0` and `gobject-2.0` — no libusb, no libudev,
no pthread beyond what glib pulls. The build type is `plain` (no `-g`): see
`docs/prebuilds.md` for why a debug map would make otherwise identical
builds differ byte for byte.

## The GIR is the contract, and it is typed from

This package's `build/GjsifyUsb-1.0.gir` is what the JavaScript side is
typed from: `@gjsify/webusb` generates its TypeScript declarations from it
with [ts-for-gir](https://github.com/gjsify/ts-for-gir), so the tuple return
types GI produces (`[GBytes | null, number]`) are checked by the compiler
rather than guessed at.

**After a change to the C API, regenerate those declarations:**

```sh
gjsify workspace @gjsify/webusb-native run build:meson   # a current GIR
gjsify workspace @gjsify/webusb run build:gir-types      # the declarations
gjsify workspace @gjsify/webusb run build:types          # ship them
```

The generated file lives in `@gjsify/webusb` (`src/ts/gjsifyusb-1.0.d.ts`)
and is checked in — it is not built here, because this package contains no
JavaScript.

## Testing

```sh
gjsify workspace @gjsify/webusb-native run test:meson
```

**Every test is hardware-free.** There is no USB device on a CI runner, and a
test that needs one would be red everywhere except a desk with hardware
attached. So the tests prove what CAN be proven without one:

- `usb-lifecycle` (C): every entry point answers with a `GError`, not a
  crash, when it is given something it cannot use — a closed descriptor, a
  bus that does not exist, a length that contradicts its data. The error
  domain and the code are checked, so the three conditions stay
  distinguishable.
- `usb-lifecycle-gjs` (gjs): the same API through the **typelib**, which
  proves the GIR annotations `@gjsify/webusb` codes against — a failure
  arrives as a thrown `GLib.Error` whose `domain` is
  `GjsifyUsb.error_quark()`.
- `elf-deps` (Python): what the library **links** and **exports**, read back
  from the built file with `readelf` rather than from `meson.build`. The
  promise is about the artifact, not the recipe.

### What only hardware can say

Nothing in this repository claims a transfer works. These are open, and
`TODO.md` § 3 keeps them visible:

| Question | Needs |
|---|---|
| Does a control transfer of 0x7000 bytes succeed? | a device that sends more than the caller wants |
| Does `control_abort` report the surplus length? | the same |
| Does the EBUSY → DISCONNECT → retry path work? | two processes racing for one interface |
| Does a bulk transfer move data at the advertised rate? | a device with a bulk endpoint |

## See also

- [`@gjsify/webusb`](../webusb/README.md) — the WebUSB API on top of this.
