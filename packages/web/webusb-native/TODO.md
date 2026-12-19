# TODO — @gjsify/webusb / @gjsify/webusb-native

What is deliberately NOT done in this change, so that nobody mistakes the
absence for an oversight. Each item names what has to happen and what it
depends on.

## 1. The CI workflow that builds the prebuilds

**Not done here, on purpose.** `.github/workflows/` is untouched by this change.

The native package needs a workflow that builds `linux-x64` and `linux-arm64`
and commits the staged artifacts, the way `@gjsify/gamepad-native` does it.
The work depends on:

- the repository's prebuild conventions (`docs/prebuilds.md`),
- the `gjsify.platforms` declaration in `packages/web/webusb-native/package.json`
  (already there: `linux-x64`, `linux-arm64`),
- a decision on whether the arm64 build runs natively, in a container, or
  through cross-compilation. The library links only glib and glibc, so a
  cross-compiler with a glib sysroot is enough — but the sysroot has to
  exist first.

## 2. The per-target packages

**Not done here, on purpose.** `packages/web/webusb-native-linux-x64` and
`packages/web/webusb-native-linux-arm64` do not exist yet. They are what
`optionalDependencies` in `packages/web/webusb-native/package.json` names,
and what `scripts/stage-prebuild.mjs` stages into.

Each one is a package that carries the prebuilt `libgjsifyusb.so` and the
`GjsifyUsb-1.0.typelib` for one target, with the `gjsify.platforms`
declaration the manifest-conformance checks expect. The pattern to copy is
`packages/web/gamepad-native-linux-x64/`.

They are ALSO what the native package's `optionalDependencies` will name.
That block is NOT in `packages/web/webusb-native/package.json` yet, because
a dependency on a workspace that does not exist makes `gjsify install` fail
for the WHOLE workspace — and that failure would block every other package
in the monorepo. The two packages and the dependency block belong together,
in this order:

1. Create `@gjsify/webusb-native-linux-x64` and
   `@gjsify/webusb-native-linux-arm64`.
2. Add them to the native package's `optionalDependencies`.
3. Add them to the root workspace list.

Until they exist, `@gjsify/webusb` works from a locally built typelib
(`meson setup build . && meson compile -C build` in the native package, with
the build directory on `GI_TYPELIB_PATH` and `LD_LIBRARY_PATH`).

## 3. The hardware tests

**Not done here, on purpose, and not to be faked.** Every test in this change
is hardware-free: the C test proves the error paths, the gjs test proves the
typelib loads and the GIR annotations hold, the ELF check proves the library
links and exports what it promises.

What only hardware can say:

| Question | Why a runner cannot answer it |
|---|---|
| Does a control transfer of 0x7000 bytes succeed? | libusb caps at 4096; the whole point of this library is that usbfs does not. Needs a device that sends more than the caller wants. |
| Does `control_abort` report the surplus length? | Needs a device that answers a GET_STATUS with more bytes than the buffer. |
| Does the EBUSY → DISCONNECT → retry path work? | Needs two processes racing for one interface. |
| Does a bulk transfer move data at the advertised rate? | Needs a device with a bulk endpoint. |
| Does the RCM handshake work end to end? | Needs a Switch in console mode. |

The device list the API was designed against is in
`packages/web/webusb-native/README.md` § Testing.

## 4. The `configurations` model

**Deliberately minimal.** `USBDevice.configurations` is derived from the
kernel's sysfs tree, which describes the device's CONFIGURATION descriptors
only coarsely — the interface ALTERNATES and the endpoint table come from
`/sys/bus/usb/devices/<dev>/:<cfg>.<int>`, and the kernel exposes the endpoint
list only through the binary descriptor, not as files. The package therefore
reports the interfaces it can read and says plainly that the alternate
settings and the endpoint tables are not modelled. What the spec's consumers
actually need — `configurationValue`, `interfaces[]`, `interfaceNumber`,
`alternate`, `endpointNumber`, `direction` — is what is there.

Reading the binary descriptors directly (they are in
`/sys/bus/usb/devices/<dev>/descriptors`) would complete the model. That is
a separate piece of work, and it is NOT in this change.

## 5. `requestDevice` without a chooser

`USB.requestDevice(filters)` picks the FIRST matching device when the caller
supplies no chooser. In a browser the user picks from a dialog; on GJS there
is no dialog, so the default is a documented choice, not a stand-in for one.
A GTK chooser is the obvious next step and belongs to the consumer, not to
this package — the chooser is a callback parameter for exactly that reason.
