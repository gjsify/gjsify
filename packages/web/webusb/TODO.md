# TODO — @gjsify/webusb

What is deliberately NOT done in this package, so that nobody mistakes the
absence for an oversight. The native package's own list is in
[`../webusb-native/TODO.md`](../webusb-native/TODO.md); § 1–§ 3 there apply
here too (the CI workflow, the per-target packages, the hardware tests).

## 1. The configurations model

**Deliberately minimal, and it is a LIMITATION, not a stub.**

`USBDevice.configurations` reports the device's **active** configuration only.
`configurations` therefore has one entry, or none when the device has no
active configuration. The other configurations of a multi-configuration device
are not enumerated, and neither are the alternate settings beyond the first:
`USBInterface.alternates` has one entry.

The reason is sysfs: `/sys/bus/usb/devices/<dev>` describes the device coarsely
— `bNumConfigurations`, `bConfigurationValue`, the interface directories — but
not the CONFIGURATION descriptors themselves. Reading those means parsing the
binary descriptor in `/sys/bus/usb/devices/<dev>/descriptors`, which needs the
device to be readable.

The README's § Limits table states the same limits where a reader will find
them.

## 2. `getDevices` has no permission filter

The spec's `getDevices()` answers only the devices the **user granted**; the
grant list lives in the browser. On a desktop there is no such list, so this
package answers every device the kernel knows.

That is a deliberate, documented difference — not a bug to be fixed silently.
A consumer that needs the narrower set must filter by
`{ vendorId, productId, classCode }` itself, or use `requestDevice`, which
takes the filters as arguments.

## 3. `requestDevice` opens no dialog

Without a chooser, `requestDevice(filters)` answers the **first** matching
device. In a browser the user picks from a dialog; on GJS there is none, so the
default is a documented choice, not a stand-in for one.

The chooser is a callback parameter for exactly that reason:

```js
await usb.requestDevice([{ vendorId: 0x046d }], (candidates) => {
    // show a GTK dialog; return the device the user picked
    return candidates[0];
});
```

A GTK chooser belongs to the consumer, not to this package.

## 4. `clearHalt` does not re-issue the transfer

The spec's `clearHalt(endpointNumber)` clears the halt and **returns the
result of the retried transfer**. This package clears the halt (the kernel's
`USBDEVFS_CLEAR_HALT`) and returns `void`.

Re-issuing the transfer would mean remembering the transfer's parameters
across the halt, and the spec does not say which transfer it was. The
deviation is stated in the README's § Limits table.

## 5. Isochronous transfers are not supported

`isochronousTransferIn` and `isochronousTransferOut` reject with
`NotSupportedError`. The `usbdevfs` bulk path (`USBDEVFS_BULK`) cannot frame
an isochronous transfer; the kernel's own iso support is a different ioctl
family that this native library does not use.

## 6. Device events

The spec's `connect` and `disconnect` events on `navigator.usb` are not
implemented. The kernel's uevent stream would be the source, and that is a
separate piece of work.

## 7. `controlTransferInAbort` is not in the spec

`controlTransferInAbort(setup, length)` is **this package's** extension, not
part of the WebUSB spec. It maps to the native `control_abort`, which submits
a control URB, discards it and reaps it.

It exists for the case the spec cannot express: a control transfer whose
device **aborts** the request. The kernel's `USBDEVFS_REAPURB` then waits
forever and the transfer never returns — neither data nor an error. The abort
path is the only way out. It returns `{ status, actualLength }`, the urb's own
status code and the length actually received.

Its shape MIRRORS `controlTransferIn`: the same spec-shaped setup, the same
`bmRequestType` assembly (with the IN direction bit), and the length as the
second argument. The two must not drift apart — a drifted `bmRequestType` is
invisible, because the device simply does not answer and the caller sees a
timeout.

## 8. The browser slot

`package.json`'s `gjsify.runtimes` claims `browser: "none"`. The spec's API
IS the browser's, so the browser slot could be `"partial"` with the
implementation delegated to `navigator.usb` — the same shape
`@gjsify/webserial` uses for its `PortSource` seam.

That is deliberately left for a follow-up: a browser build needs a
`BrowserUsbTransport` whose `open`/`close` are the browser's own
`USBDevice.open`/`close`, and the package's `USB` namespace would need a
browser backend behind the same `DeviceSource` seam. The seam is already there
for it.
