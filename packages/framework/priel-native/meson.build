# GjsifyPriel — libpriel (touch-first Adwaita widgets, JumpLink/priel), shipped as
# ONE relocatable shared library plus its typelib (ADR 0017), so `gi://Priel`
# can be imported on a host that has no libpriel package.
#
# No C of our own: this wraps the upstream library unchanged (LGPL-2.1-or-later,
# see README.md § License). What this file adds is what makes it shippable as a
# prebuild: an UNVERSIONED leaf the typelib names (`libpriel-0.so`), and tests
# that read back what the build produced.
#
# The `behaviour/` static library (`ebb_*`) is already linked into libpriel and
# its symbols are hidden upstream, so no version script is needed here; the
# `elf-deps` test asserts that rather than assuming it.
project('GjsifyPriel', 'c',
    version: '0.0.1',
    meson_version: '>= 1.3.2',
    license: 'LGPL-2.1-or-later',
    # `release` keeps priel's `-DPRIEL_MEASUREMENT_KNOBS` (an env-var knob that
    # only measurement builds read) out of the shipped library, and carries no
    # `-g`, so no CI object path reaches the image.
    default_options: ['buildtype=release'],
)

if host_machine.system() != 'linux'
    error('@gjsify/priel-native builds for linux only (README.md § Platforms). ' +
          'This host is ' + host_machine.system() + '.')
endif

priel = subproject('priel',
    default_options: [
        'introspection=enabled',
        'vapi=disabled',
        'documentation=false',
        'tests=false',
        'examples=false',
    ],
)
priel_lib = priel.get_variable('libpriel')
priel_gir = priel.get_variable('priel_gir')[0]

# The shipped set is re-derived rather than patched: meson's `soversion` makes
# `libpriel-0.so.0.0.1` with `libpriel-0.so.0` / `libpriel-0.so` as symlinks, and
# the GIR records the middle one. `stage-prebuild.mjs` copies file by file, so the
# chain would ship three identical copies. Same three steps as spiel-native.
priel_so_leaf = 'libpriel-0.so'

priel_so = custom_target(priel_so_leaf,
    input: priel_lib,
    output: priel_so_leaf,
    command: ['cp', '-L', '@INPUT@', '@OUTPUT@'],
    build_by_default: true,
)

priel_gir_relinked = custom_target('Priel-0.gir',
    input: priel_gir,
    output: 'Priel-0.gir',
    # No backslash escapes: meson rewrites `\\.` in a string literal on its way to
    # the program (spiel-native/meson.build § 3 has the measurement).
    command: [find_program('sed'), '-e',
              's|shared-library="libpriel-0.so.0"|shared-library="' + priel_so_leaf + '"|',
              '@INPUT@'],
    capture: true,
    build_by_default: true,
)

priel_typelib = custom_target('Priel-0.typelib',
    input: priel_gir_relinked,
    output: 'Priel-0.typelib',
    command: [
        find_program('g-ir-compiler', 'gi-compile-repository'),
        '--output', '@OUTPUT@',
        '--shared-library', priel_so_leaf,
        '@INPUT@',
    ],
    depends: [priel_so],
    build_by_default: true,
)

python3 = find_program('python3', required: false)
if python3.found()
    test('elf-deps', python3,
         args: [files('test/check-elf-deps.py'), priel_so.full_path()],
         depends: [priel_so])
endif

gjs = find_program('gjs', required: false)
if gjs.found()
    gi_env = {
        'GI_TYPELIB_PATH': meson.current_build_dir(),
        'LD_LIBRARY_PATH': meson.current_build_dir(),
    }
    # Widgets need a display. `test/run-headless.sh` starts one when none is
    # given (see the file); the type-registration test below needs none.
    test('load-typelib-gjs', gjs,
         args: ['-m', files('test/load-typelib.gjs.js')],
         depends: [priel_so, priel_typelib],
         timeout: 60,
         env: gi_env)
    test('widget-gjs', gjs,
         args: ['-m', files('test/widget.gjs.js')],
         depends: [priel_so, priel_typelib],
         timeout: 120,
         is_parallel: false,
         env: gi_env)
endif
