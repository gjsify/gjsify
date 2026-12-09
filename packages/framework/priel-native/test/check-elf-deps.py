#!/usr/bin/env python3
"""What `libpriel-0.so` links and exports, read back from the built file.

Three claims meson.build makes, none of which the build log can prove:

  1. DT_NEEDED names only libc and the GNOME/GTK stack the host provides.
     The `behaviour/` static library (`ebb_*`) is linked in, so no libebb entry.
  2. The dynamic symbol table exports only `priel_*`: upstream builds with
     hidden visibility and the `ebb_*` symbols must not leak.
  3. No undefined symbol asks for a glibc version above the floor recorded
     in the platform package manifests (printed, and bounded by GLIBC_MAX).

Prints all three measurements so the CI log carries them, and exits 1 on any
entry outside the claims. Uses `readelf` and `nm` (binutils).
"""
import re
import subprocess
import sys

ALLOWED_NEEDED = re.compile(
    r"^(libc\.so\.6|libm\.so\.6|libdl\.so\.2|libpthread\.so\.0|ld-linux[-\w.]*\.so\.\d+"
    r"|libglib-2\.0\.so\.0|libgobject-2\.0\.so\.0|libgio-2\.0\.so\.0|libgmodule-2\.0\.so\.0"
    r"|libgtk-4\.so\.1|libadwaita-1\.so\.0|libgraphene-1\.0\.so\.0"
    r"|libpango-1\.0\.so\.0|libpangocairo-1\.0\.so\.0|libcairo\.so\.2|libcairo-gobject\.so\.2"
    r"|libharfbuzz(-subset)?\.so\.0|libfribidi\.so\.0|libfontconfig\.so\.1"
    r"|libgdk_pixbuf-2\.0\.so\.0|libepoxy\.so\.0)$"
)

MIN_PRIEL_EXPORTS = 50
GLIBC_MAX = (2, 38)


def readelf(*args):
    return subprocess.run(["readelf", "--wide", *args], check=True, capture_output=True, text=True).stdout


def undefined_versions(path):
    out = subprocess.run(["nm", "-D", "--undefined-only", path], check=True, capture_output=True, text=True).stdout
    found = []
    for line in out.splitlines():
        cols = line.split()
        if len(cols) == 2 and "@GLIBC_" in cols[1]:
            symbol, _, version = cols[1].partition("@")
            found.append((symbol, version))
    return found


def glibc_version(text):
    return tuple(int(p) for p in text.removeprefix("GLIBC_").split("."))


def main(path):
    needed = re.findall(r"\(NEEDED\)\s+Shared library: \[([^\]]+)\]", readelf("-d", path))
    exported = []
    for line in readelf("--dyn-syms", path).splitlines():
        cols = re.sub(r"\[[^\]]*\]", " ", line).split()
        if len(cols) >= 8 and cols[4] in ("GLOBAL", "WEAK") and cols[6] != "UND":
            exported.append(cols[7].split("@")[0])

    priel = [s for s in exported if s.startswith("priel_")]
    other = [s for s in exported if not s.startswith("priel_")]
    versions = undefined_versions(path)
    newest = max(versions, key=lambda v: glibc_version(v[1]), default=None)
    print(path)
    print(f"  NEEDED   ({len(needed)}): {', '.join(needed)}")
    print(f"  exported ({len(exported)}): {len(priel)} priel_*" + (f", plus {other}" if other else ""))
    print(f"  glibc max: {newest[0]}@{newest[1]}" if newest else "  glibc max: no versioned undefined symbol")

    problems = [f"NEEDED {n} is not an OS/GNOME library" for n in needed if not ALLOWED_NEEDED.match(n)]
    problems += [f"exports {s}, which is not priel_*" for s in other]
    if newest and glibc_version(newest[1])[:2] > GLIBC_MAX:
        problems.append(f"references {newest[0]}@{newest[1]}, above the glibc floor {GLIBC_MAX[0]}.{GLIBC_MAX[1]}")
    if not needed or len(priel) < MIN_PRIEL_EXPORTS:
        problems.append(
            f"parsed {len(needed)} NEEDED / {len(priel)} priel_* exports — "
            "either visibility hid the API or readelf's format moved"
        )
    for p in problems:
        print(f"  FAIL: {p}")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
