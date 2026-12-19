# GjsifyUsb — raw Linux usbdevfs behind a small C API, the backend of
# @gjsify/webusb.
#
# WHY NOT libusb. libusb's Linux backend refuses a control transfer larger than
# MAX_CTRL_BUFFER_LENGTH (4096 bytes, libusb/os/linux_usbfs.c), and its
# synchronous path cannot express a control transfer with a timeout. A
# Nintendo Switch RCM wants a 0x7000-byte GET_STATUS; an Apple DFU device
# wants a timeout. Chromium talks to usbfs directly and works on both, so this
# library does the same: the ioctls are a stable kernel ABI and need nothing
# but glibc and GLib.
#
# C, not Vala: the API is a flat set of functions over an int descriptor, with
# no object model to express. GLib is there for GError and GBytes, and the
# GIR the JavaScript side imports.
project('GjsifyUsb', 'c', version: '1.0',
        meson_version: '>= 1.3.0',
        # `buildtype=plain` = NO `-g`. The sibling bridges reach the same
        # property; the reasoning is in docs/prebuilds.md: a debug map makes
        # otherwise identical builds differ byte for byte, and the map names
        # intermediate object files no consumer can have.
        default_options: ['c_std=c11', 'buildtype=plain'])

system = host_machine.system()
if system != 'linux'
    # The kernel's usbfs ABI is Linux's. Another OS would need a different
    # transport entirely (libusb, IOKit, WinUSB), which is a different
    # library — this one has no meaning there.
    error('GjsifyUsb speaks the Linux usbdevfs ABI. ' + system + ' is not Linux.')
endif

cc = meson.get_compiler('c')
gnome = import('gnome')

# Only glib-2.0 and gobject-2.0: the API hands out GError and GBytes, and the
# GIR needs GObject in its includes. NOTHING else — no libusb, no libudev, no
# pthread beyond what glib itself pulls.
#
# On darwin the GNOME libraries come from the HOST PROCESS, never from a
# recorded load command: a Mach-O that names its own GLib path gets a SECOND
# GLib next to the host's (two GType registries, then SIGSEGV), so the
# dependencies are reduced to compile args and the symbols are left to the
# flat namespace with `-undefined dynamic_lookup`. The library itself refuses
# to build off Linux, but the rule is the repo's for every meson.build that
# links GLib (docs/prebuilds.md § One GLib), and the link file is checked from
# any host.
host_provided = ['glib-2.0', 'gobject-2.0']
host_system = host_machine.system()

glib_deps = []
foreach pkg : host_provided
    dep = dependency(pkg)
    glib_deps += host_system == 'darwin' \
        ? dep.partial_dependency(compile_args: true, includes: true) \
        : dep
endforeach

host_provided_link_args = host_system == 'darwin' ? ['-Wl,-undefined,dynamic_lookup'] : []

# The library has to be findable beside its typelib — the requirement
# check-prebuild-loader-path.mjs enforces on every shipped prebuild.
rpath = '$ORIGIN'

version_script = meson.current_source_dir() / 'src' / 'c' / 'gjsify-usb.map'

libgjsifyusb = library('gjsifyusb', 'src/c/gjsify-usb.c',
    dependencies: glib_deps,
    # `_POSIX_C_SOURCE=200809L` is asked for HERE, not only in the source: it
    # is what makes glibc declare O_CLOEXEC, which the library needs so a
    # descriptor never leaks into a child process. A feature-test macro must
    # be visible before the first system header, and a compiler flag is the
    # one place that is guaranteed.
    c_args: ['-DGJSIFY_USB_COMPILATION', '-D_POSIX_C_SOURCE=200809L'],
    link_args: host_provided_link_args + [
        # ELF has ONE flat symbol namespace, so hiding the API's surroundings
        # is not optional: the version script exports the API and nothing else.
        '-Wl,--version-script=' + version_script,
        '-Wl,--as-needed',
        '-Wl,--strip-debug',
    ],
    link_depends: files('src/c/gjsify-usb.map'),
    install: true,
    install_rpath: rpath,
    build_rpath: rpath,
)

# GIR from the header only: it carries every annotation and doc comment, and
# the .c file has the kernel headers the scanner has no reason to parse.
gir = gnome.generate_gir(libgjsifyusb,
    sources: files('src/c/gjsify-usb.h'),
    namespace: 'GjsifyUsb',
    nsversion: '1.0',
    identifier_prefix: 'GjsifyUsb',
    symbol_prefix: 'gjsify_usb',
    includes: ['GObject-2.0'],
    header: 'gjsify-usb.h',
    install: true,
    install_dir_gir: get_option('datadir') / 'gir-1.0',
    install_dir_typelib: get_option('libdir') / 'girepository-1.0',
    extra_args: ['--quiet', '--warn-all'],
)

# ----------------------------------------------------------------------------
# Tests — hardware-free only. There is no USB device on a CI runner, so every
# test here proves what can be proven WITHOUT one: that the typelib loads and
# the GIR annotations hold (the gjs leg), that the error paths answer as
# documented (the C leg), and that the library links and exports exactly what
# it promises (the ELF leg).
# ----------------------------------------------------------------------------
lifecycle = executable('usb-lifecycle', 'test/usb-lifecycle.c',
    dependencies: glib_deps,
    link_with: libgjsifyusb,
    include_directories: include_directories('src/c'),
    # The test opens /dev/null, and open(2) is a POSIX.2008 declaration.
    c_args: ['-D_POSIX_C_SOURCE=200809L'],
)
test('usb-lifecycle', lifecycle)

# The same API through the TYPELIB under gjs — the path @gjsify/webusb takes.
# The build directory holds both the typelib and the library its
# `shared-library` names. Plain JS on purpose: meson runs it before any
# TypeScript of this repo is built.
gjs = find_program('gjs', required: false)
if gjs.found()
    test('usb-lifecycle-gjs', gjs,
         args: ['-m', files('test/usb-lifecycle.gjs.js')],
         depends: [libgjsifyusb, gir],
         env: {
             'GI_TYPELIB_PATH': meson.current_build_dir(),
             'LD_LIBRARY_PATH': meson.current_build_dir(),
         })
endif

# What the library LINKS and EXPORTS, read back from the built file rather
# than from meson.build: the promise is about the artifact, not the recipe.
python3 = find_program('python3', required: false)
if python3.found()
    test('elf-deps', python3,
         args: [files('test/check-elf-deps.py'), libgjsifyusb.full_path()],
         depends: libgjsifyusb)
endif
