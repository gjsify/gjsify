#!/usr/bin/env python3
"""The Linux dependency promise of @gjsify/webusb-native, read back from the
built library rather than from meson.build.

  1. DT_NEEDED names only libc, libm, libdl, libpthread, the dynamic loader
     and GLib/GObject. No libusb and no libudev: the whole point of this
     library is that it speaks the kernel's usbdevfs ABI itself, so a NEEDED
     entry for libusb would mean the 4096-byte control-transfer cap is back.
  2. The dynamic symbol table exports only `gjsify_usb_*`. ELF has one flat
     symbol namespace, so an exported libc or GLib symbol here could
     interpose on the host's.

Prints both lists, so the CI log carries the measurement, and exits 1 on any
entry outside them. Uses `readelf` (binutils) — the file format is the
contract, not whatever meson was asked to do.
"""
import re
import subprocess
import sys

ALLOWED_NEEDED = re.compile(
    r"^(libc\.so\.6|libm\.so\.6|libdl\.so\.2|libpthread\.so\.0|ld-linux[-\w.]*\.so\.\d+"
    r"|libglib-2\.0\.so\.0|libgobject-2\.0\.so\.0)$"
)


def readelf(*args):
    return subprocess.run(["readelf", "--wide", *args], check=True, capture_output=True, text=True).stdout


def main(path):
    needed = re.findall(r"\(NEEDED\)\s+Shared library: \[([^\]]+)\]", readelf("-d", path))
    exported = []
    for line in readelf("--dyn-syms", path).splitlines():
        cols = line.split()
        # Num: Value Size Type Bind Vis Ndx Name — defined (Ndx != UND), GLOBAL/WEAK.
        if len(cols) >= 8 and cols[4] in ("GLOBAL", "WEAK") and cols[6] != "UND":
            exported.append(cols[7].split("@")[0])

    print(f"{path}")
    print(f"  NEEDED   ({len(needed)}): {', '.join(needed)}")
    ok = all(s.startswith("gjsify_usb_") for s in exported)
    print(
        f"  exported ({len(exported)}): all gjsify_usb_*"
        if ok
        else f"  exported ({len(exported)}): {exported}"
    )

    problems = [f"NEEDED {n} is not an OS/GLib library" for n in needed if not ALLOWED_NEEDED.match(n)]
    problems += [f"exports {s}, which is not gjsify_usb_*" for s in exported if not s.startswith("gjsify_usb_")]
    # An empty parse would pass everything above; the library links libc and
    # exports the whole API, so zero of either means the parse stopped reading.
    if not needed or len(exported) < 5:
        problems.append(f"parsed {len(needed)} NEEDED / {len(exported)} exports — readelf's format moved")
    for p in problems:
        print(f"  FAIL: {p}")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
