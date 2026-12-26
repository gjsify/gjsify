# GjsifySecret — the OS credential store behind a GObject API, the backend of
# the `keychain` and `wincred` drivers of @gjsify/secret-store (ADR 0152).
#
# C: Security.framework and wincred are C APIs. One portable GObject layer, one
# backend per OS. Linux builds the "unsupported" backend only so g-ir-scanner can
# read the library: the win32 build compiles the GIR that Linux scans.
project('GjsifySecret', 'c', version: '1.0',
        meson_version: '>= 1.3.0',
        default_options: ['c_std=c11', 'buildtype=plain'])

system = host_machine.system()
is_darwin = system == 'darwin'
is_windows = system == 'windows'
is_linux = system == 'linux'
if not (is_darwin or is_windows or is_linux)
    error('GjsifySecret is built for darwin, linux and win32 (ADR 0152). ' + system + ' is none of them.')
endif

cc = meson.get_compiler('c')
gnome = import('gnome')
fs = import('fs')

# darwin: GLib resolves against the HOST process, never a second copy
# (docs/prebuilds.md § One GLib). The test executables are their own host and
# link GLib for real, hence both lists.
host_provided = ['glib-2.0', 'gobject-2.0', 'gio-2.0']
glib_deps = []
dependencies = []
foreach pkg : host_provided
    dep = dependency(pkg)
    glib_deps += dep
    dependencies += is_darwin ? dep.partial_dependency(compile_args: true, includes: true) : dep
endforeach

sources = ['src/c/gjsify-secret.c']
c_args = ['-DGJSIFY_SECRET_COMPILATION']
link_args = []
if is_darwin
    sources += 'src/c/gjsify-secret-darwin.c'
    link_args += [
        '-framework', 'CoreFoundation', '-framework', 'Security',
        '-Wl,-undefined,dynamic_lookup',
        '-Wl,-exported_symbol,_gjsify_secret_*',
        '-Wl,-dead_strip',
        '-Wl,-dead_strip_dylibs',
        '-Wl,-S',
        '-Wl,-headerpad_max_install_names',
    ]
elif is_windows
    sources += 'src/c/gjsify-secret-win32.c'
    dependencies += cc.find_library('advapi32')
    dependencies += cc.find_library('kernel32')
else
    sources += 'src/c/gjsify-secret-unsupported.c'
    link_args += ['-Wl,--version-script=' + meson.current_source_dir() / 'src' / 'c' / 'gjsify-secret.map']
endif

rpath = ''
if is_darwin
    rpath = '@loader_path'
elif is_linux
    rpath = '$ORIGIN'
endif

libgjsifysecret = library('gjsifysecret', sources,
    dependencies: dependencies,
    c_args: c_args,
    link_args: link_args,
    install: true,
    install_rpath: rpath,
    build_rpath: rpath,
)

if is_windows
    prebuilt_gir = get_option('prebuilt_gir')
    if prebuilt_gir == ''
        error('-Dprebuilt_gir=<dir holding GjsifySecret-1.0.gir> is required on win32; ' +
              'the GIR is scanned on Linux (see prebuilds.yml).')
    endif
    gir_file = configure_file(input: prebuilt_gir / 'GjsifySecret-1.0.gir',
                              output: 'GjsifySecret-1.0.gir', copy: true)
    gir = custom_target('GjsifySecret-1.0.typelib',
        input: gir_file,
        output: 'GjsifySecret-1.0.typelib',
        command: [
            find_program('g-ir-compiler', 'gi-compile-repository'),
            '--output', '@OUTPUT@',
            '--shared-library', fs.name(libgjsifysecret.full_path()),
            '@INPUT@',
        ],
        depends: libgjsifysecret,
        install: true,
        install_dir: get_option('libdir') / 'girepository-1.0',
        build_by_default: true,
    )
else
    gir = gnome.generate_gir(libgjsifysecret,
        sources: files('src/c/gjsify-secret.h'),
        namespace: 'GjsifySecret',
        nsversion: '1.0',
        identifier_prefix: 'GjsifySecret',
        symbol_prefix: 'gjsify_secret',
        includes: ['GObject-2.0', 'Gio-2.0'],
        header: 'gjsify-secret.h',
        install: true,
        install_dir_gir: get_option('datadir') / 'gir-1.0',
        install_dir_typelib: get_option('libdir') / 'girepository-1.0',
        extra_args: ['--quiet', '--warn-all'],
    )
endif

# The contract vectors (test/contract.js) run through the typelib against the
# REAL OS store: gjs on macOS (brew gjs), node-gi on Windows, which has no GJS.
# Linux has no store behind this library, so no test is registered there.
if is_darwin
    gjs = find_program('gjs', required: false)
    if gjs.found()
        test('contract-gjs', gjs,
             args: ['-m', files('test/contract.gjs.js')],
             depends: [libgjsifysecret, gir],
             timeout: 120,
             is_parallel: false,
             env: {
                 'GI_TYPELIB_PATH': meson.current_build_dir(),
                 'DYLD_LIBRARY_PATH': meson.current_build_dir(),
             })
    endif
endif

# Under node-gi too, on both OSes: it is a different host from gjs. On darwin the
# dylib binds GLib and GIO to whatever the host loaded before it (dynamic_lookup),
# and gjs always has both, so only the node run sees a host that lacks one.
if is_windows or is_darwin
    node = find_program('node', required: false)
    node_gi_dir = '../../node-gi/node-gi'
    node_gi_target = is_windows ? 'win32-x64' : 'darwin-arm64'
    node_gi_addon = [
        node_gi_dir / 'prebuilds' / node_gi_target / 'node_gi.node',
        node_gi_dir / 'build' / 'Release' / 'node_gi.node',
        node_gi_dir / 'build' / 'Debug' / 'node_gi.node',
    ]
    node_gi_built = false
    if node.found()
        foreach candidate : node_gi_addon
            if fs.exists(candidate)
                node_gi_built = true
            endif
        endforeach
    endif
    if node_gi_built
        # prepend, never replace: GTK's typelib directory and bin (GLib's DLLs)
        # are already on the path, and the library the typelib names sits beside it.
        node_env = environment()
        node_env.prepend('GI_TYPELIB_PATH', meson.current_build_dir())
        node_env.prepend(is_windows ? 'PATH' : 'DYLD_LIBRARY_PATH', meson.current_build_dir())
        test('contract-node', node,
             args: [files('test/contract.node.js')],
             depends: [libgjsifysecret, gir],
             timeout: 120,
             is_parallel: false,
             env: node_env)
    else
        message('node-gi not built: skipping contract-node (npm install in packages/node-gi/node-gi)')
    endif
endif
