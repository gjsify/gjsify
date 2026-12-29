// SPDX-License-Identifier: MIT
// @gjsify/gi-runtime-android's build decisions, checked without an NDK, an Android
// GObject-Introspection prefix or a NativeScript AAR.
//
// Same arrangement and the same reason as android-link-libs.test.mjs: the bundle build
// needs a cross toolchain and a meson tree nothing in CI has, so no test can reach it by
// running it, and a decision nothing checks is a decision that drifts. The failures
// asserted here are the ones whose only other detector is a device:
//
//   - a soname the closure walk cannot resolve crashes `dlopen` before any JavaScript runs;
//   - a typelib taken from an ABI nothing measured describes the wrong struct layout;
//   - a bundled library with no attribution ships a licence violation in every APK.
//
// Each of those is a thrown error with the name in it, and each has a test below that
// asserts the throw rather than the happy path, because the happy path is what the real
// build prints and the throw is what no run exercises.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    aarEntries,
    loadAlignments,
    misalignedLibraries,
    parseNeeded,
    planClosure,
    planGiRoots,
    readLicenseCorpus,
    planTypelibs,
    renderAndroidManifest,
    renderNotice,
    renderRuntimeManifest,
    REQUIRED_NAMESPACES,
    selectGioModules,
} from '../../gi-runtime-android/scripts/build-gi-runtime-android.mjs';
import { checkSysrootPins, describePinMismatch, readDeviceManifests } from '../gi-runtime-pin.js';
import { planTypelibSet } from '../../scripts/typelib-backers.mjs';
import { buildZip, dosDateTime } from '../../scripts/aar-zip.mjs';

const pkgDir = fileURLToPath(new URL('../../gi-runtime-android/', import.meta.url));
const manifest = JSON.parse(readFileSync(`${pkgDir}package.json`, 'utf8'));
const licenseTable = JSON.parse(readFileSync(`${pkgDir}licenses/bundled-projects.json`, 'utf8'));
const declaredDivergence = JSON.parse(readFileSync(`${pkgDir}typelib-abi-divergence.json`, 'utf8'));
const baseline = JSON.parse(readFileSync(`${pkgDir}payload-baseline.json`, 'utf8'));
const buildInputs = JSON.parse(readFileSync(`${pkgDir}build-inputs.json`, 'utf8'));

/** A GI prefix as the closure walk sees it: DT_NEEDED per soname, `null` outside the prefix. */
function prefix(libraries) {
    return (soname) => (soname in libraries ? libraries[soname] : null);
}

describe('parseNeeded: the DT_NEEDED lines of llvm-readelf -d', () => {
    // Shape taken from a real `llvm-readelf -d libnode_gi.so`, including the entries that
    // must NOT be read as dependencies: SONAME and RUNPATH also carry a bracketed name.
    const output = [
        '',
        'Dynamic section at offset 0x12d000 contains 29 entries:',
        '  Tag                Type                 Name/Value',
        ' 0x0000000000000001 (NEEDED)             Shared library: [libgirepository-2.0.so]',
        ' 0x0000000000000001 (NEEDED)             Shared library: [libgobject-2.0.so]',
        ' 0x0000000000000001 (NEEDED)             Shared library: [libNativeScript.so]',
        ' 0x000000000000000e (SONAME)             Library soname: [libnode_gi.so]',
        ' 0x000000000000001d (RUNPATH)            Library runpath: [$ORIGIN]',
        ' 0x0000000000000007 (RELA)               0x1234',
        '',
    ].join('\n');

    it('reads the dependencies in link order', () => {
        assert.deepEqual(parseNeeded(output), ['libgirepository-2.0.so', 'libgobject-2.0.so', 'libNativeScript.so']);
    });

    it('does not mistake SONAME or RUNPATH for a dependency', () => {
        const needed = parseNeeded(output);
        assert.ok(!needed.includes('libnode_gi.so'));
        assert.ok(!needed.some((name) => name.includes('ORIGIN')));
    });

    it('answers an empty list for a static or dependency-free object', () => {
        assert.deepEqual(parseNeeded('Dynamic section at offset 0x0 contains 0 entries:\n'), []);
    });
});

describe('16 KB pages: every library in the payload is aligned to them', () => {
    /** A 64-bit ELF header and program headers of the given `[p_type, p_align]`. */
    const elf = (segments) => {
        const out = Buffer.alloc(64 + segments.length * 56);
        out.set([0x7f, 0x45, 0x4c, 0x46, 2, 1]);
        out.writeBigUInt64LE(64n, 0x20);
        out.writeUInt16LE(56, 0x36);
        out.writeUInt16LE(segments.length, 0x38);
        segments.forEach(([type, align], i) => {
            out.writeUInt32LE(type, 64 + i * 56);
            out.writeBigUInt64LE(BigInt(align), 64 + i * 56 + 0x30);
        });
        return out;
    };
    const PT_LOAD = 1;
    const PT_DYNAMIC = 2;

    it('reads the LOAD segments and no other', () => {
        const bytes = elf([
            [PT_LOAD, 0x4000],
            [PT_DYNAMIC, 8],
            [PT_LOAD, 0x1000],
        ]);
        assert.deepEqual(loadAlignments(bytes), [0x4000, 0x1000]);
    });

    it('refuses bytes that are not a 64-bit ELF', () => {
        assert.throws(() => loadAlignments(Buffer.alloc(64)), /not a 64-bit little-endian ELF/);
    });

    it('names a library with one 4 KB segment, or with none at all', () => {
        assert.deepEqual(misalignedLibraries({ 'b.so': [0x4000, 0x1000], 'a.so': [], 'ok.so': [0x4000, 0x10000] }), [
            'a.so (no LOAD)',
            'b.so (0x4000 0x1000)',
        ]);
    });

    for (const abi of ['arm64-v8a', 'x86_64']) {
        it(`${abi}: libnode_gi.so and every library of the pinned sysroot are aligned`, () => {
            const { loadAlign } = baseline.graph[abi];
            for (const soname of [...baseline.planned[abi].libraries, 'libgtk-4.so', 'libssl.so', 'libgioopenssl.so']) {
                assert.ok(soname in loadAlign, `${soname} was not measured`);
            }
            assert.deepEqual(misalignedLibraries(loadAlign), []);
        });
    }

    it('the baseline was measured on the sysroot the build pins', () => {
        assert.equal(baseline.sysroot.tag, buildInputs.sysroot.tag);
    });
});

describe('planClosure: what the AAR carries is measured, not listed', () => {
    const giPrefix = {
        'libnode_gi.so': ['libgirepository-2.0.so', 'libcairo.so', 'libNativeScript.so', 'liblog.so'],
        'libgirepository-2.0.so': ['libgobject-2.0.so', 'libffi.so', 'libc.so'],
        'libgobject-2.0.so': ['libglib-2.0.so', 'libffi.so'],
        'libglib-2.0.so': ['libz.so', 'libc.so', 'libm.so'],
        'libcairo.so': ['libpixman-1.so', 'libglib-2.0.so'],
        'libpixman-1.so': ['libm.so'],
        'libffi.so': ['libc.so'],
    };

    it('bundles the transitive closure and nothing the root itself is', () => {
        const { bundle } = planClosure({ roots: ['libnode_gi.so'], needed: prefix(giPrefix) });
        assert.deepEqual(bundle, [
            'libcairo.so',
            'libffi.so',
            'libgirepository-2.0.so',
            'libglib-2.0.so',
            'libgobject-2.0.so',
            'libpixman-1.so',
        ]);
    });

    it('reaches a library only a dependency of a dependency names', () => {
        // libpixman-1 is nowhere in libnode_gi.so's own DT_NEEDED — it arrives through
        // cairo. A hand-written list is exactly where this one goes missing.
        const { bundle } = planClosure({ roots: ['libnode_gi.so'], needed: prefix(giPrefix) });
        assert.ok(bundle.includes('libpixman-1.so'));
    });

    it('separates the libraries the process already has, with no duplicate of them bundled', () => {
        const { bundle, system } = planClosure({ roots: ['libnode_gi.so'], needed: prefix(giPrefix) });
        assert.deepEqual(system, ['libNativeScript.so', 'libc.so', 'liblog.so', 'libm.so', 'libz.so']);
        for (const soname of system) assert.ok(!bundle.includes(soname));
    });

    it('FAILS BY NAME on a soname that is neither in the prefix nor known to be provided', () => {
        // The failure this function exists for: the APK would lack a library the loader
        // resolves at startup, and the only other place that shows up is a device.
        const grown = { ...giPrefix, 'libcairo.so': ['libpixman-1.so', 'libselinux.so'] };
        assert.throws(() => planClosure({ roots: ['libnode_gi.so'], needed: prefix(grown) }), /libselinux\.so/);
    });

    it('names every unknown soname at once, so one build tells the whole story', () => {
        const grown = { ...giPrefix, 'libcairo.so': ['libxcb.so', 'libselinux.so'] };
        assert.throws(
            () => planClosure({ roots: ['libnode_gi.so'], needed: prefix(grown) }),
            (error) => {
                assert.match(error.message, /libselinux\.so, libxcb\.so/);
                return true;
            },
        );
    });

    it('refuses a root the prefix does not have, which is a caller bug and not a missing dep', () => {
        assert.throws(
            () => planClosure({ roots: ['libnope.so'], needed: prefix(giPrefix) }),
            /libnope\.so is not readable/,
        );
    });

    it('terminates on a dependency cycle', () => {
        const cyclic = { 'a.so': ['b.so'], 'b.so': ['a.so', 'c.so'], 'c.so': ['b.so'] };
        assert.deepEqual(planClosure({ roots: ['a.so'], needed: prefix(cyclic) }).bundle, ['b.so', 'c.so']);
    });

    // ADR 0117 § 2: a selected namespace's backer is in the prefix and in NOBODY's
    // DT_NEEDED, so the only way into the payload is to start the walk there as well.
    const seeded = {
        ...giPrefix,
        'libgtk-4.so': ['libgraphene-1.0.so', 'libglib-2.0.so', 'liblog.so'],
        'libgraphene-1.0.so': ['libm.so'],
    };

    it('bundles a seed and everything under it, which no root reaches', () => {
        const { bundle } = planClosure({ roots: ['libnode_gi.so'], seeds: ['libgtk-4.so'], needed: prefix(seeded) });
        assert.ok(bundle.includes('libgtk-4.so'));
        assert.ok(bundle.includes('libgraphene-1.0.so'));
    });

    it('leaves the default closure exactly as it was when nothing is seeded', () => {
        const withEmpty = planClosure({ roots: ['libnode_gi.so'], seeds: [], needed: prefix(seeded) });
        const without = planClosure({ roots: ['libnode_gi.so'], needed: prefix(seeded) });
        assert.deepEqual(withEmpty, without);
        assert.ok(!without.bundle.includes('libgtk-4.so'));
    });

    it('keeps a seed that is also a root unbundled, so the addon is not staged twice', () => {
        // Asking for a namespace backed by libnode_gi.so itself must not put a second
        // copy of the addon in the AAR.
        const { bundle } = planClosure({
            roots: ['libnode_gi.so'],
            seeds: ['libnode_gi.so'],
            needed: prefix(giPrefix),
        });
        assert.ok(!bundle.includes('libnode_gi.so'));
    });

    it('still separates system libraries a seed pulls in', () => {
        const { bundle, system } = planClosure({
            roots: ['libnode_gi.so'],
            seeds: ['libgtk-4.so'],
            needed: prefix(seeded),
        });
        assert.ok(system.includes('liblog.so'));
        assert.ok(!bundle.includes('liblog.so'));
    });

    it('refuses a seed the prefix does not have', () => {
        assert.throws(
            () => planClosure({ roots: ['libnode_gi.so'], seeds: ['libnope.so'], needed: prefix(giPrefix) }),
            /libnope\.so is not readable/,
        );
    });
});

describe('planGiRoots: a requested namespace becomes the seeds that back it', () => {
    // Shaped like the pinned Android prefix reads: HarfBuzz backs its typelib with
    // libharfbuzz-gobject.so, which is NOT what Pango or Gtk link against, so selecting
    // Gtk without walking the typelib dependency graph leaves that backer unshipped and
    // `planTypelibSet` blocks the whole set.
    const typelibs = [
        { key: 'GLib-2.0', namespace: 'GLib', sharedLibraries: ['libglib-2.0.so'], dependencies: [] },
        {
            key: 'GObject-2.0',
            namespace: 'GObject',
            sharedLibraries: ['libgobject-2.0.so'],
            dependencies: ['GLib-2.0'],
        },
        {
            key: 'HarfBuzz-0.0',
            namespace: 'HarfBuzz',
            sharedLibraries: ['libharfbuzz-gobject.so'],
            dependencies: ['GObject-2.0'],
        },
        {
            key: 'Pango-1.0',
            namespace: 'Pango',
            sharedLibraries: ['libpango-1.0.so'],
            dependencies: ['HarfBuzz-0.0', 'GObject-2.0'],
        },
        {
            key: 'Gtk-4.0',
            namespace: 'Gtk',
            sharedLibraries: ['libgtk-4.so'],
            dependencies: ['Pango-1.0', 'HarfBuzz-0.0'],
        },
        { key: 'GLibUnix-2.0', namespace: 'GLibUnix', sharedLibraries: [], dependencies: ['GLib-2.0'] },
        { key: 'Gdk-4.0', namespace: 'Gdk', sharedLibraries: ['libgtk-4.so'], dependencies: ['cairo-1.0'] },
    ];

    it('seeds the backer the requested namespace names', () => {
        const { seeds } = planGiRoots({ namespaces: ['Pango'], typelibs });
        assert.ok(seeds.includes('libpango-1.0.so'));
    });

    it('seeds the backers of the whole typelib dependency closure', () => {
        // The measured failure: seeding only libgtk-4.so leaves libharfbuzz-gobject.so
        // out, and `planTypelibSet` then reports HarfBuzz-0.0 as blocked.
        const { seeds } = planGiRoots({ namespaces: ['Gtk'], typelibs });
        assert.deepEqual([...seeds].sort(), [
            'libglib-2.0.so',
            'libgobject-2.0.so',
            'libgtk-4.so',
            'libharfbuzz-gobject.so',
            'libpango-1.0.so',
        ]);
    });

    it('walks a diamond once and terminates', () => {
        // Gtk reaches HarfBuzz both directly and through Pango.
        const { seeds } = planGiRoots({ namespaces: ['Gtk', 'Pango'], typelibs });
        assert.equal(new Set(seeds).size, seeds.length);
    });

    it('accepts a pinned Ns-Version as well as a bare Ns', () => {
        assert.deepEqual(planGiRoots({ namespaces: ['Pango-1.0'], typelibs }).seeds.sort(), [
            'libglib-2.0.so',
            'libgobject-2.0.so',
            'libharfbuzz-gobject.so',
            'libpango-1.0.so',
        ]);
    });

    it('reports which typelib each request resolved to', () => {
        assert.deepEqual(planGiRoots({ namespaces: ['Gtk'], typelibs }).resolved, [
            { requested: 'Gtk', key: 'Gtk-4.0' },
        ]);
    });

    it('contributes nothing for a header-only namespace, which is not an error', () => {
        const { seeds, resolved } = planGiRoots({ namespaces: ['GLibUnix'], typelibs });
        assert.deepEqual(seeds, ['libglib-2.0.so']);
        assert.deepEqual(resolved, [{ requested: 'GLibUnix', key: 'GLibUnix-2.0' }]);
    });

    it('FAILS BY NAME on a namespace the prefix has no typelib for', () => {
        // Soup is the ADR's example: an app imports it, the sysroot does not carry it,
        // and the alternative is an APK that throws on the import at runtime.
        assert.throws(() => planGiRoots({ namespaces: ['Soup'], typelibs }), /no typelib for Soup/);
    });

    it('names every missing namespace at once and lists what is on offer', () => {
        assert.throws(
            () => planGiRoots({ namespaces: ['Soup', 'WebKit'], typelibs }),
            (error) => {
                assert.match(error.message, /Soup, WebKit/);
                assert.match(error.message, /Gtk/);
                return true;
            },
        );
    });

    it('REFUSES a bare namespace the prefix has two versions of, rather than guessing', () => {
        // Picking by sort order here would choose an ABI for the app silently.
        const twoGtk = [
            ...typelibs,
            { key: 'Gtk-3.0', namespace: 'Gtk', sharedLibraries: ['libgtk-3.so'], dependencies: [] },
        ];
        assert.throws(() => planGiRoots({ namespaces: ['Gtk'], typelibs: twoGtk }), /Gtk-3\.0, Gtk-4\.0/);
    });

    it('skips a dependency with no typelib, leaving planTypelibSet the single judge', () => {
        // Gdk-4.0 depends on cairo-1.0 and this prefix ships no cairo typelib. Refusing
        // here would be a second gate for what `planTypelibSet` already names.
        const { seeds } = planGiRoots({ namespaces: ['Gdk'], typelibs });
        assert.deepEqual(seeds, ['libgtk-4.so']);
    });

    it('asks for nothing when no namespace is declared', () => {
        assert.deepEqual(planGiRoots({ namespaces: [], typelibs }), { seeds: [], resolved: [] });
    });
});

describe('planTypelibs: one assets tree, so every ABI has to agree about it', () => {
    const shared = () => ({
        'GLib-2.0.typelib': Buffer.from('glib'),
        'GObject-2.0.typelib': Buffer.from('gobject'),
        'Gio-2.0.typelib': Buffer.from('gio'),
    });
    const perAbi = (x86Overrides = {}, drop = []) => {
        const x86 = { ...shared(), ...x86Overrides };
        for (const name of drop) delete x86[name];
        return { 'arm64-v8a': new Map(Object.entries(shared())), x86_64: new Map(Object.entries(x86)) };
    };
    const declared = (divergent = [], sourceAbi = 'arm64-v8a') => ({ sourceAbi, divergent });

    it('accepts byte-identical sets and reports no divergence', () => {
        const plan = planTypelibs({ perAbi: perAbi(), declared: declared() });
        assert.equal(plan.sourceAbi, 'arm64-v8a');
        assert.deepEqual(plan.typelibs, ['GLib-2.0.typelib', 'GObject-2.0.typelib', 'Gio-2.0.typelib']);
        assert.deepEqual(plan.divergent, []);
    });

    it('FAILS, with both byte counts, on a divergence nothing declared', () => {
        // The one that cannot be caught later: a shared asset tree describing the wrong
        // layout produces wrong field reads on the other ABI, not an error.
        assert.throws(
            () => planTypelibs({ perAbi: perAbi({ 'Gio-2.0.typelib': Buffer.from('gio-x86') }), declared: declared() }),
            (error) => {
                assert.match(
                    error.message,
                    /Gio-2\.0\.typelib differs between arm64-v8a \(3 bytes\) and x86_64 \(7 bytes\)/,
                );
                assert.match(error.message, /typelib-abi-divergence\.json/);
                return true;
            },
        );
    });

    it('accepts a declared divergence and names it, so the build report says which', () => {
        const plan = planTypelibs({
            perAbi: perAbi({ 'GLib-2.0.typelib': Buffer.from('glib-x86') }),
            declared: declared([{ typelib: 'GLib-2.0.typelib' }]),
        });
        assert.deepEqual(plan.divergent, ['GLib-2.0.typelib']);
    });

    it('refuses a source ABI this run never measured', () => {
        assert.throws(
            () => planTypelibs({ perAbi: perAbi(), declared: declared([], 'armeabi-v7a') }),
            /armeabi-v7a, which is not among/,
        );
    });

    it('refuses a set another ABI is missing part of', () => {
        assert.throws(
            () => planTypelibs({ perAbi: perAbi({}, ['Gio-2.0.typelib']), declared: declared() }),
            /x86_64 is missing Gio-2\.0\.typelib/,
        );
    });

    it('refuses a typelib only the other ABI has, which the asset tree could not carry', () => {
        assert.throws(
            () => planTypelibs({ perAbi: perAbi({ 'Gtk-4.0.typelib': Buffer.from('gtk') }), declared: declared() }),
            /x86_64 has Gtk-4\.0\.typelib, which arm64-v8a does not/,
        );
    });

    it('the committed declaration explains each divergence with a measurement', () => {
        assert.ok(declaredDivergence.sourceAbi.length > 0);
        for (const entry of declaredDivergence.divergent) {
            assert.ok(entry.reason.length > 80, `${entry.typelib} is declared divergent without saying why`);
            assert.ok(entry.measuredBytes[declaredDivergence.sourceAbi] > 0, `${entry.typelib} has no measured size`);
        }
    });
});

describe('renderNotice: nothing ships unattributed', () => {
    const system = ['libc.so', 'libNativeScript.so'];

    it('FAILS BY NAME on a bundled library the table does not attribute', () => {
        assert.throws(
            () =>
                renderNotice({
                    bundled: ['libglib-2.0.so', 'libwhat.so'],
                    system,
                    table: licenseTable,
                    corpus: null,
                    abis: ['arm64-v8a'],
                }),
            /libwhat\.so is in the bundled closure with no entry/,
        );
    });

    it('FAILS on a soname mapped to a project the table does not describe', () => {
        const broken = { ...licenseTable, libraries: { ...licenseTable.libraries, 'libglib-2.0.so': 'ghost' } };
        assert.throws(
            () =>
                renderNotice({ bundled: ['libglib-2.0.so'], system, table: broken, corpus: null, abis: ['arm64-v8a'] }),
            /project "ghost"/,
        );
    });

    it('attributes every library of the real table, grouped by project with its upstream', () => {
        const bundled = Object.keys(licenseTable.libraries);
        const notice = renderNotice({
            bundled,
            system,
            table: licenseTable,
            corpus: null,
            abis: ['arm64-v8a', 'x86_64'],
        });
        for (const soname of bundled) assert.ok(notice.includes(`\`${soname}\``), `${soname} is not in the notice`);
        for (const project of Object.values(licenseTable.projects)) {
            assert.ok(notice.includes(`### ${project.name}`), `${project.name} has no section`);
            assert.ok(notice.includes(project.upstream), `${project.name} has no upstream`);
        }
    });

    it('says the texts are not embedded instead of claiming terms it cannot read', () => {
        const notice = renderNotice({
            bundled: ['libglib-2.0.so'],
            system,
            table: licenseTable,
            corpus: null,
            abis: ['arm64-v8a'],
        });
        assert.match(notice, /NOT EMBEDDED/);
        assert.ok(
            !/SPDX-License-Identifier: (MIT|LGPL)/.test(notice),
            'the notice states an SPDX expression it did not read off the prefix',
        );
    });

    it('lists what is deliberately NOT bundled, with who supplies it', () => {
        const notice = renderNotice({
            bundled: ['libglib-2.0.so'],
            system,
            table: licenseTable,
            corpus: null,
            abis: ['arm64-v8a'],
        });
        assert.match(notice, /- `libNativeScript\.so` — the NativeScript runtime AAR/);
        assert.match(notice, /- `libc\.so` — Bionic/);
    });

    it('embeds the text when a corpus supplies one, and drops the disclaimer', () => {
        const corpus = new Map([['glib', [{ name: 'COPYING', body: 'GNU LESSER GENERAL PUBLIC LICENSE\n' }]]]);
        const notice = renderNotice({
            bundled: ['libglib-2.0.so'],
            system,
            table: licenseTable,
            corpus,
            abis: ['arm64-v8a'],
        });
        assert.match(notice, /<summary>COPYING<\/summary>/);
        assert.match(notice, /GNU LESSER GENERAL PUBLIC LICENSE/);
        assert.ok(!notice.includes('NOT EMBEDDED'));
    });
});

describe('renderAndroidManifest: the one XML an AAR must have', () => {
    const xml = renderAndroidManifest({ packageName: 'studio.artandcode.gjsify.gi_runtime', minSdk: 24 });

    it('declares the package name and the SDK floor AGP reads', () => {
        assert.match(xml, /package="studio\.artandcode\.gjsify\.gi_runtime"/);
        assert.match(xml, /android:minSdkVersion="24"/);
    });

    it('declares nothing else — no permission, no component, nothing exported', () => {
        assert.ok(!/uses-permission|<activity|<service|<receiver|<provider|android:exported/.test(xml));
    });
});

/** The DOS epoch, which every entry is stamped with so the AAR is byte-reproducible. */
const MTIME = 315532800;

const samplePayload = {
    'arm64-v8a': { nodeGi: Buffer.from('addon-arm64'), libs: new Map([['libglib-2.0.so', Buffer.from('glib-arm64')]]) },
    x86_64: { nodeGi: Buffer.from('addon-x86_64'), libs: new Map([['libglib-2.0.so', Buffer.from('glib-x86_64')]]) },
};
const sampleTypelibs = new Map([['GLib-2.0.typelib', Buffer.from('typelib-bytes')]]);

describe('aarEntries: the archive layout AGP and NativeScript key on', () => {
    const entries = aarEntries({ perAbi: samplePayload, typelibs: sampleTypelibs, mtime: MTIME });

    it('lays the payload out where AGP merges it from', () => {
        assert.deepEqual(entries.map((entry) => entry.path).sort(), [
            'AndroidManifest.xml',
            'assets/app/girepository-1.0/GLib-2.0.typelib',
            'classes.jar',
            'jni/arm64-v8a/libglib-2.0.so',
            'jni/arm64-v8a/libnode_gi.so',
            'jni/x86_64/libglib-2.0.so',
            'jni/x86_64/libnode_gi.so',
        ]);
    });

    it('keeps the two ABIs apart, so a universal APK and abiFilters both work', () => {
        const arm = entries.find((entry) => entry.path === 'jni/arm64-v8a/libnode_gi.so');
        const x86 = entries.find((entry) => entry.path === 'jni/x86_64/libnode_gi.so');
        assert.equal(arm.data.toString(), 'addon-arm64');
        assert.equal(x86.data.toString(), 'addon-x86_64');
    });

    it('carries an empty but well-formed classes.jar, which AGP requires to exist', () => {
        const jar = entries.find((entry) => entry.path === 'classes.jar').data;
        assert.equal(jar.length, 22, 'an empty ZIP is the EOCD alone');
        assert.equal(jar.readUInt32LE(0), 0x06054b50);
        assert.equal(jar.readUInt16LE(10), 0, 'and it has no entries');
    });

    it('marks the shared libraries executable and leaves the assets alone', () => {
        for (const entry of entries) {
            const expected = entry.path.endsWith('.so') ? 0o755 : undefined;
            assert.equal(entry.mode, expected, entry.path);
        }
    });

    it('puts the typelibs exactly where host.nativescript.js looks without configuration', () => {
        // NativeScript extracts the APK's `assets/app/**` to `<appDir>/app/**`, so the asset
        // path minus its `assets/` prefix IS the device path — and that is the loader's own
        // default for __NODE_GI_TYPELIB_PATH. The two agreeing is why an app installing this
        // plugin sets no globals at all, and nothing but this test holds them together.
        const host = readFileSync(new URL('../host.nativescript.js', import.meta.url), 'utf8');
        assert.ok(
            host.includes('/app/girepository-1.0'),
            'the loader default moved; the AAR asset dir must move with it',
        );
        const typelib = entries.find((entry) => entry.path.endsWith('.typelib'));
        assert.equal(typelib.path, 'assets/app/girepository-1.0/GLib-2.0.typelib');
    });
});

/**
 * The central directory, read back without the writer's help.
 *
 * A round trip through `buildZip`'s own structures would prove only that it is
 * self-consistent. This walks the EOCD and the central directory by offset, the way AGP's
 * reader does, so a field written into the wrong place fails here instead of in gradle.
 */
function readCentralDirectory(zip) {
    const eocdAt = zip.length - 22;
    assert.equal(
        zip.readUInt32LE(eocdAt),
        0x06054b50,
        'the EOCD is not at a fixed offset, so an archive comment crept in',
    );
    const count = zip.readUInt16LE(eocdAt + 10);
    const size = zip.readUInt32LE(eocdAt + 12);
    const start = zip.readUInt32LE(eocdAt + 16);
    assert.equal(start + size, eocdAt, 'the central directory offset and size do not meet the EOCD');

    const out = [];
    let at = start;
    for (let index = 0; index < count; index += 1) {
        assert.equal(zip.readUInt32LE(at), 0x02014b50, `central header ${index}`);
        const nameLength = zip.readUInt16LE(at + 28);
        const record = {
            madeBy: zip.readUInt16LE(at + 4),
            method: zip.readUInt16LE(at + 10),
            time: zip.readUInt16LE(at + 12),
            date: zip.readUInt16LE(at + 14),
            crc: zip.readUInt32LE(at + 16),
            compressed: zip.readUInt32LE(at + 20),
            uncompressed: zip.readUInt32LE(at + 24),
            external: zip.readUInt32LE(at + 38),
            localAt: zip.readUInt32LE(at + 42),
            path: zip.toString('utf8', at + 46, at + 46 + nameLength),
        };
        // The bytes, found through the local header the central directory points at.
        assert.equal(zip.readUInt32LE(record.localAt), 0x04034b50, `local header of ${record.path}`);
        const localNameLength = zip.readUInt16LE(record.localAt + 26);
        const localExtraLength = zip.readUInt16LE(record.localAt + 28);
        const dataAt = record.localAt + 30 + localNameLength + localExtraLength;
        assert.equal(zip.toString('utf8', record.localAt + 30, record.localAt + 30 + localNameLength), record.path);
        record.data = zip.subarray(dataAt, dataAt + record.compressed);
        out.push(record);
        at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    }
    return out;
}

describe('aar-zip: the archive a reader that is not this writer sees', () => {
    const entries = aarEntries({ perAbi: samplePayload, typelibs: sampleTypelibs, mtime: MTIME });
    const zip = buildZip(entries, MTIME);
    const records = readCentralDirectory(zip);

    it('holds every entry, with its bytes reachable through the local header', () => {
        assert.equal(records.length, entries.length);
        for (const entry of entries) {
            const record = records.find((candidate) => candidate.path === entry.path);
            assert.ok(record !== undefined, `${entry.path} is not in the central directory`);
            assert.deepEqual(Buffer.from(record.data), Buffer.from(entry.data), entry.path);
        }
    });

    it('stores rather than deflates, so AGP can page a .so straight out of the APK', () => {
        for (const record of records) {
            assert.equal(record.method, 0, record.path);
            assert.equal(record.compressed, record.uncompressed, record.path);
        }
    });

    it('reports POSIX modes a reader will actually interpret', () => {
        // The bug this caught: without S_IFREG in the high bits every entry read back as
        // `?rw-r--r--`, mode written or not, because unzip only trusts the field when the
        // file-type bits are set.
        for (const record of records) {
            assert.equal(record.madeBy >> 8, 3, 'the high byte must say Unix or the mode is not read at all');
            assert.equal((record.external >>> 16) & 0o170000, 0o100000, `${record.path} has no S_IFREG`);
            const expected = record.path.endsWith('.so') ? 0o755 : 0o644;
            assert.equal((record.external >>> 16) & 0o7777, expected, record.path);
        }
    });

    it('stamps one date on everything and sorts the names, so the bytes are reproducible', () => {
        assert.deepEqual([...new Set(records.map((record) => `${record.date}:${record.time}`))], ['33:0']);
        const paths = records.map((record) => record.path);
        assert.deepEqual(paths, paths.toSorted());
        assert.deepEqual(buildZip([...entries].reverse(), MTIME), zip, 'input order changed the archive');
    });

    it('refuses a timestamp the format cannot represent instead of wrapping it', () => {
        assert.deepEqual(dosDateTime(MTIME), { date: 33, time: 0 });
        assert.throws(() => dosDateTime(0), /predates the DOS epoch/);
    });
});

describe('the package itself: what npm installs and what a checkout keeps', () => {
    it('declares the notice the licence field points at, and ships the directory holding it', () => {
        // `bundled-license` in manifest-conformance enforces the pair; this is the local
        // half, so the package fails here too rather than only in a repo-wide audit.
        assert.equal(manifest.license, 'SEE LICENSE IN platforms/THIRD-PARTY-NOTICES.md');
        assert.ok(manifest.files.includes('platforms'));
    });

    it('is a NativeScript-only package, and claims no gjsify.platforms', () => {
        // It ships an AAR, not a `prebuilds/<target>/node_gi.node`, so `android-*` in
        // `gjsify.platforms` would promise a loadable artifact the conformance rules then
        // look for. `runtimes.nativescript: native` plus nativescriptPlatforms says what is
        // true instead.
        assert.equal(manifest.gjsify.runtimes.nativescript, 'native');
        assert.deepEqual(manifest.gjsify.nativescriptPlatforms, ['android']);
        assert.equal(manifest.gjsify.platforms, undefined);
        for (const runtime of ['gjs', 'node', 'browser']) assert.equal(manifest.gjsify.runtimes[runtime], 'none');
    });

    it('carries the `nativescript` key, without which the CLI never calls it a plugin', () => {
        // The NS CLI writes `platforms/android/dependencies.json` from the dependencies whose
        // manifest has this key, and the generated gradle scans THAT list for `platforms/android`
        // AARs. Drop the key and everything else still works — npm installs the package, the
        // import resolves, `isPresent` is true — while the APK gets no payload at all and the
        // device reports a dlopen failure that reads like a node-gi bug. So it is asserted here,
        // where the cause is one line away from the symptom.
        assert.equal(typeof manifest.nativescript?.platforms?.android, 'string');
        assert.equal(manifest.nativescript.platforms.ios, undefined, 'the payload is Android-only');
    });

    it('declares the Node-API floor as a peer, at the version the AAR was linked against', () => {
        // The AAR is linked against the libNativeScript.so build-inputs.json pins, and
        // `napi_*` is the whole reason: 9.1.0-alpha.6 exports NONE of those symbols, 9.1.1
        // exports 145. So the peer range is not a guess about compatibility, it is the
        // version this payload's undefined symbols were resolved from, and the two numbers
        // cannot drift — the floor is what the gradle guard and npm both read, while
        // build-inputs.json is what the release job downloads.
        assert.equal(manifest.peerDependencies['@nativescript/android'], `>=${buildInputs.nativescript.version}`);
        // `nativescript.platforms.android` is documented as the minimum supported runtime.
        // The NS CLI only tests the key for PRESENCE (it reads the manifest to decide what
        // is a native Android plugin, never comparing versions), so a stale value here is
        // never contradicted by a build — it is simply a false claim in published metadata.
        assert.equal(manifest.nativescript.platforms.android, buildInputs.nativescript.version);
    });

    it('is exercised on the device by the runtime it declares, not an older one', () => {
        // tests/integration/nativescript-gi is the only consumer in the repo that installs
        // this package, so it is the only place the floor is ever proven on hardware. Pinned
        // below the floor it would prove the opposite and still pass its own gradle guard.
        const consumer = JSON.parse(
            readFileSync(
                new URL('../../../../tests/integration/nativescript-gi/package.json', import.meta.url),
                'utf8',
            ),
        );
        assert.equal(consumer.devDependencies['@nativescript/android'], buildInputs.nativescript.version);
    });

    it('lets gradle fail by name on a runtime without Node-API, floor read not hardcoded', () => {
        // Reading the floor out of package.json is what keeps ONE number in the repo: the
        // npm tarball carries `files`, and `build-inputs.json` is not in it, so a gradle
        // script that wanted the pin directly would have to copy it. A hardcoded version
        // here would pass this file's other assertions while silently enforcing yesterday's.
        const gradle = readFileSync(`${pkgDir}platforms/android/include.gradle`, 'utf8');
        assert.match(gradle, /peerDependencies\?\.get\('@nativescript\/android'\)/);
        assert.match(gradle, /napi_create_type_error/);
        assert.doesNotMatch(
            gradle.replace(/^\s*\/\/.*$/gm, ''),
            /\d+\.\d+\.\d+/,
            'include.gradle names a version outside a comment',
        );
    });

    it('node-gi never depends on it — resolved by name, like the GTK bundle (ADR 0023)', () => {
        // @gjsify/node-gi is tier 2 and has to stay installable with zero Android bytes:
        // npm has no per-platform file filtering, so a dependency here would put a 33 MB
        // AAR into every Node install of node-gi.
        const nodeGi = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
        for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
            assert.equal(nodeGi[field]?.[manifest.name], undefined, `${field} names ${manifest.name}`);
        }
    });

    it('keeps the gradle guard in the checkout while ignoring the payload beside it', () => {
        // The guard is only useful when the payload is missing, which is exactly when a
        // blanket `platforms/*` would have dropped it from the checkout too.
        const ignore = readFileSync(`${pkgDir}.gitignore`, 'utf8');
        assert.match(ignore, /^platforms\/\*$/m);
        assert.match(ignore, /^!platforms\/android\/include\.gradle$/m);
        const gradle = readFileSync(`${pkgDir}platforms/android/include.gradle`, 'utf8');
        assert.match(gradle, /gi-runtime-android\.aar/);
        assert.match(gradle, /throw new GradleException/);
        assert.match(gradle, /build-gi-runtime-android\.mjs/);
    });

    it('the host-side view agrees with the archive the build writes', () => {
        // Two files name the asset directory: the builder, which puts the typelibs there,
        // and index.js, which tells a harness where they land. They are the same string or
        // a device harness looks in the wrong place.
        const entries = aarEntries({ perAbi: samplePayload, typelibs: sampleTypelibs, mtime: MTIME });
        const index = readFileSync(`${pkgDir}index.js`, 'utf8');
        const assetDir = entries.find((entry) => entry.path.endsWith('.typelib')).path.replace(/\/[^/]+$/, '');
        assert.ok(
            index.includes(`export const typelibAssetDir = '${assetDir}';`),
            `index.js does not name ${assetDir}`,
        );
        assert.ok(index.includes(`export const deviceTypelibSubdir = '${assetDir.replace('assets/', '')}';`));
    });
});

describe('readLicenseCorpus: a licence file is read or the build stops', () => {
    function corpus(setup) {
        const root = mkdtempSync(join(tmpdir(), 'licorpus-'));
        mkdirSync(join(root, 'glib'));
        setup(root);
        return root;
    }

    it('follows a symlink that resolves inside the tree', () => {
        const root = corpus((r) => {
            writeFileSync(join(r, 'glib', 'LGPL.txt'), 'real text');
            symlinkSync('LGPL.txt', join(r, 'glib', 'COPYING'));
        });
        try {
            const texts = readLicenseCorpus(root).get('glib');
            assert.deepEqual(
                texts.map((t) => [t.name, t.body]),
                [
                    ['COPYING', 'real text'],
                    ['LGPL.txt', 'real text'],
                ],
            );
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });

    it('throws naming a dangling symlink and its target instead of dropping it', () => {
        const root = corpus((r) => {
            writeFileSync(join(r, 'glib', 'OTHER'), 'x');
            symlinkSync('/nonexistent/build-host/LGPL.txt', join(r, 'glib', 'COPYING'));
        });
        try {
            assert.throws(
                () => readLicenseCorpus(root),
                (e) => /glib\/COPYING is a dangling symlink -> \/nonexistent\/build-host\/LGPL\.txt/.test(e.message),
            );
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });
});

describe('payload-baseline.json: selecting nothing ships what ADR 0110 measured', () => {
    // The one property this whole mechanism has to keep and no diff can show: an app that
    // names no namespace gets the payload a device was once measured carrying. Replayed
    // from the frozen link graph rather than re-measured, because measuring needs the NDK
    // and the sha256-pinned sysroot, and a check that cannot run is not a check.
    //
    // The bytes themselves are not reproducible here (ADR 0110 counted COMPRESSED zip
    // entries of a gradle release build), so what is asserted is the layer below them: the
    // exact set of entries those bytes account for, and that the recorded totals still add
    // up entry-wise. A selection bug changes the SET long before it changes a size.
    const ABIS = ['arm64-v8a', 'x86_64'];
    const replay = (abi, namespaces) => {
        const { needed, typelibs } = baseline.graph[abi];
        const { seeds } = planGiRoots({ namespaces, typelibs });
        const { bundle, system } = planClosure({
            roots: ['libnode_gi.so'],
            seeds,
            needed: (soname) => (soname in needed ? needed[soname] : null),
        });
        const libraries = ['libnode_gi.so', ...bundle];
        const plan = planTypelibSet({
            typelibs,
            libraries: new Set(libraries),
            caseInsensitive: false,
            requiredNamespaces: REQUIRED_NAMESPACES,
        });
        assert.deepEqual(plan.problems, [], `${abi}: the typelib set is not self-contained`);
        return {
            libraries: libraries.sort(),
            system: [...system].sort(),
            typelibs: plan.copy.map((typelib) => typelib.name).sort(),
        };
    };

    for (const abi of ABIS) {
        it(`${abi}: the default plan is byte-for-byte the baseline's`, () => {
            assert.deepEqual(replay(abi, []), baseline.planned[abi]);
        });

        it(`${abi}: the baseline is the entry set ADR 0110 counted`, () => {
            const measured = baseline.measured[abi];
            assert.equal(baseline.planned[abi].libraries.length, measured.libraries);
            assert.equal(
                baseline.planned[abi].typelibs.length,
                measured.typelibs + baseline.addedSinceMeasured[abi].length,
            );
            // The report split the payload total the same way; if these stop agreeing, the
            // numbers quoted above came from two different builds.
            assert.equal(measured.libraryBytes + baseline.measured.typelibBytes, measured.payloadBytes);
        });

        it(`${abi}: an explicit core namespace changes nothing`, () => {
            // `GLib` is already in the default payload, so naming it is a no-op — the
            // regression this closes is a selection that bundles a second copy of what the
            // closure walk already reached, or re-seeds it as a root.
            assert.deepEqual(replay(abi, ['GLib']), baseline.planned[abi]);
        });

        it(`${abi}: selecting Graphene only ADDS to the baseline`, () => {
            // The positive half: the mechanism does change the payload, and never by
            // dropping something the default carried. Graphene is the cheapest namespace
            // the pinned prefix can actually resolve (GTK is an add-on namespace now; the
            // prefix has no introspection data for — ADR 0117's Implementation note).
            const selected = replay(abi, ['Graphene']);
            for (const soname of baseline.planned[abi].libraries) {
                assert.ok(selected.libraries.includes(soname), `${soname} fell out of the payload`);
            }
            for (const name of baseline.planned[abi].typelibs) {
                assert.ok(selected.typelibs.includes(name), `${name} fell out of the payload`);
            }
            assert.ok(selected.libraries.includes('libgraphene-1.0.so'));
            assert.ok(selected.typelibs.includes('Graphene-1.0.typelib'));
            assert.deepEqual(selected.system, baseline.planned[abi].system);
        });

        it(`${abi}: a namespace the pinned prefix has no typelib for fails by name`, () => {
            // The failure an app hits for a dependency that was never cross-compiled. It
            // has to name the namespace: the alternative is an APK that installs and throws
            // at the import, on a device, with nothing pointing back at this list.
            assert.throws(
                () => replay(abi, ['Soup']),
                (e) => /planGiRoots: the GI prefix has no typelib for Soup\./.test(e.message),
            );
        });
    }
});

describe('runtime manifest: the sysroot pin each AAR carries (ADR 0117 § 5)', () => {
    const sysroot = {
        repository: 'gjsify/android-sysroot',
        tag: '2026.11.03',
        assets: { x86_64: { sha256: 'bb' }, 'arm64-v8a': { sha256: 'aa' } },
    };
    const spec = {
        name: '@gjsify/gi-runtime-android-gtk',
        version: '1.2.3',
        sysroot,
        abis: ['x86_64', 'arm64-v8a'],
        libraries: { 'arm64-v8a': ['libb.so', 'liba.so'], x86_64: ['liba.so'] },
        typelibs: ['Gtk-4.0', 'Adw-1'],
    };

    it('is sorted, has no timestamp and names the pin per ABI', () => {
        const text = renderRuntimeManifest(spec);
        const parsed = JSON.parse(text);
        assert.equal(parsed.sysroot.tag, '2026.11.03');
        assert.deepEqual(parsed.sysroot.sha256, { 'arm64-v8a': 'aa', x86_64: 'bb' });
        assert.deepEqual(parsed.libraries['arm64-v8a'], ['liba.so', 'libb.so']);
        assert.deepEqual(parsed.typelibs, ['Adw-1', 'Gtk-4.0']);
        assert.equal(/built|time|date/i.test(Object.keys(parsed).join(' ')), false);
        assert.equal(text, renderRuntimeManifest(spec), 'one input, one file');
    });

    it('names GIO modules only when the package carries some', () => {
        assert.equal(
            'gioModules' in JSON.parse(renderRuntimeManifest(spec)),
            false,
            'core and gtk stay byte-identical',
        );
        const tls = JSON.parse(renderRuntimeManifest({ ...spec, typelibs: [], gioModules: ['libgioopenssl.so'] }));
        assert.deepEqual(tls.gioModules, ['libgioopenssl.so']);
    });

    it('ships as an asset under its own per-package path', () => {
        const text = renderRuntimeManifest(spec);
        const entries = aarEntries({
            perAbi: { x86_64: { libs: new Map([['liba.so', Buffer.from('x')]]) } },
            typelibs: new Map(),
            mtime: MTIME,
            packageName: 'studio.artandcode.gjsify.gi_runtime_gtk',
            manifest: { id: 'gi-runtime-android-gtk', text },
        });
        const asset = entries.find((e) => e.path === 'assets/app/gi-runtime/gi-runtime-android-gtk.json');
        assert.equal(asset.data.toString('utf8'), text);
        assert.equal(
            entries.some((e) => e.path.endsWith('libnode_gi.so')),
            false,
            'an add-on carries no addon',
        );
        assert.match(entries[0].data.toString('utf8'), /studio\.artandcode\.gjsify\.gi_runtime_gtk/);
    });

    it('the AAR path agrees with the device path the startup check reads', () => {
        const dir = new URL('../../gi-runtime-android/scripts/build-gi-runtime-android.mjs', import.meta.url);
        const src = readFileSync(dir, 'utf8');
        assert.match(src, /MANIFEST_ASSET_DIR = 'assets\/app\/gi-runtime'/);
    });
});

describe('selectGioModules: the seeds nothing links (ADR 0117 stage 2)', () => {
    it('keeps the lib*.so files of the modules dir, sorted', () => {
        assert.deepEqual(
            selectGioModules(['README', 'libgioopenssl.so', 'libgiognutls.so', 'giomodule.cache'], 'x86_64'),
            ['libgiognutls.so', 'libgioopenssl.so'],
        );
    });

    it('refuses an empty modules dir instead of shipping a TLS add-on without TLS', () => {
        assert.throws(() => selectGioModules([], 'arm64-v8a'), /arm64-v8a: .*holds no GIO module/);
        assert.throws(() => selectGioModules(['giomodule.cache'], 'x86_64'), /holds no GIO module/);
    });
});

describe('describePinMismatch: refuses a mixed sysroot', () => {
    const m = (pkg, tag, sha = { 'arm64-v8a': 'aa' }) => ({ package: pkg, sysroot: { tag, sha256: sha } });

    it('accepts one package, or several on the same pin', () => {
        assert.equal(describePinMismatch([]), null);
        assert.equal(describePinMismatch([m('@gjsify/gi-runtime-android', 'T')]), null);
        assert.equal(describePinMismatch([m('a', 'T'), m('b', 'T')]), null);
    });

    it('names both packages and both tags when the tags differ', () => {
        const msg = describePinMismatch([
            m('@gjsify/gi-runtime-android-gtk', 'T2'),
            m('@gjsify/gi-runtime-android', 'T1'),
        ]);
        assert.match(msg, /@gjsify\/gi-runtime-android \(sysroot T1\)/);
        assert.match(msg, /@gjsify\/gi-runtime-android-gtk \(sysroot T2\)/);
    });

    it('names both packages when one tag hides two archives', () => {
        const msg = describePinMismatch([m('core', 'T', { 'arm64-v8a': 'aa' }), m('gtk', 'T', { 'arm64-v8a': 'bb' })]);
        assert.match(msg, /core and gtk/);
        assert.match(msg, /arm64-v8a/);
    });
});

describe('checkSysrootPins: the device side', () => {
    /** A `java.io` stand-in over a map of file name → text. */
    function fakeJava(files) {
        const names = Object.keys(files);
        class File {
            constructor(p) {
                this.p = p;
            }
            exists() {
                return true;
            }
            listFiles() {
                return names.map((n) => new File(`${this.p}/${n}`));
            }
            getName() {
                return this.p.split('/').pop();
            }
        }
        class FileInputStream {
            constructor(f) {
                this.f = f;
            }
        }
        class InputStreamReader {
            constructor(s) {
                this.s = s;
            }
        }
        class BufferedReader {
            constructor(r) {
                this.lines = files[r.s.f.getName()].split('\n');
            }
            readLine() {
                return this.lines.length ? this.lines.shift() : null;
            }
            close() {}
        }
        return { io: { File, FileInputStream, InputStreamReader, BufferedReader } };
    }
    const doc = (pkg, tag) => JSON.stringify({ package: pkg, sysroot: { tag, sha256: {} } });

    it('does nothing without a java global or a files dir', () => {
        checkSysrootPins('/data', undefined);
        checkSysrootPins(null, fakeJava({}));
    });

    it('throws on a mixed set and passes a matching one', () => {
        const read = checkSysrootPins('/d', fakeJava({ 'a.json': doc('a', 'T'), 'b.json': doc('b', 'T') }));
        assert.deepEqual(read.map((m) => m.package).sort(), ['a', 'b'], 'hands the manifests on');
        assert.throws(
            () => checkSysrootPins('/d', fakeJava({ 'a.json': doc('a', 'T1'), 'b.json': doc('b', 'T2') })),
            /a \(sysroot T1\) and b \(sysroot T2\)/,
        );
    });

    it('reports that it did not run when java.io is missing', () => {
        assert.deepEqual(readDeviceManifests('/d', {}), { manifests: [], ran: false });
    });
});

describe('gi-runtime-addon rule: the pair stays in lockstep', () => {
    const core = { rel: 'p/core', manifest: { name: 'core', version: '1.0.0' } };
    const addon = (over = {}) => ({
        rel: 'p/gtk',
        manifest: {
            name: 'gtk',
            version: '1.0.0',
            dependencies: { core: '1.0.0' },
            gjsify: { giRuntime: { core: 'core', namespaces: ['Gtk'] } },
            ...over,
        },
    });

    it('passes the real tree and a conforming pair', async () => {
        const { auditGiAddons } = await import('../../../../scripts/manifest-conformance/rules/gi-runtime-addon.mjs');
        assert.deepEqual(auditGiAddons([core, addon()]), { failures: [], addons: 1 });
        const real = ['gi-runtime-android', 'gi-runtime-android-gtk', 'gi-runtime-android-tls'].map((d) => ({
            rel: d,
            manifest: JSON.parse(readFileSync(new URL(`../../${d}/package.json`, import.meta.url), 'utf8')),
        }));
        assert.deepEqual(auditGiAddons(real).failures, []);
    });

    it('rejects a range, a version skew, and a core that lists its add-on', async () => {
        const { auditGiAddons } = await import('../../../../scripts/manifest-conformance/rules/gi-runtime-addon.mjs');
        assert.match(auditGiAddons([core, addon({ dependencies: { core: '^1.0.0' } })]).failures[0], /exact literal/);
        assert.match(auditGiAddons([core, addon({ version: '1.0.1' })]).failures[0], /lockstep/);
        const bad = { ...core, manifest: { ...core.manifest, optionalDependencies: { gtk: '1.0.0' } } };
        assert.match(auditGiAddons([bad, addon()]).failures[0], /must not depend on its add-ons/);
    });

    it('accepts an add-on of GIO modules only, and refuses one that provides nothing', async () => {
        const { auditGiAddons } = await import('../../../../scripts/manifest-conformance/rules/gi-runtime-addon.mjs');
        const giRuntime = (gi) => addon({ gjsify: { giRuntime: { core: 'core', ...gi } } });
        assert.deepEqual(
            auditGiAddons([core, giRuntime({ namespaces: [], gioModules: ['libgioopenssl.so'] })]).failures,
            [],
        );
        assert.match(auditGiAddons([core, giRuntime({ namespaces: [] })]).failures[0], /must provide something/);
        assert.match(auditGiAddons([core, giRuntime({ gioModules: [''] })]).failures[0], /must provide something/);
    });
});

describe('GI_ADDONS: the build-time catalogue matches the add-on manifest', () => {
    it('lists exactly the namespaces gjsify.giRuntime declares', () => {
        const src = readFileSync(
            fileURLToPath(new URL('../../../infra/rolldown-plugin-gjsify/src/utils/gi-selection.ts', import.meta.url)),
            'utf8',
        );
        const block = /package: '@gjsify\/gi-runtime-android-gtk',\s*namespaces: \[([^\]]*)\]/.exec(src);
        assert.ok(block, 'catalogue entry for the add-on');
        const listed = [...block[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).sort();
        const addon = JSON.parse(
            readFileSync(fileURLToPath(new URL('../../gi-runtime-android-gtk/package.json', import.meta.url)), 'utf8'),
        );
        assert.deepEqual(listed, [...addon.gjsify.giRuntime.namespaces].sort());
    });
});

describe('add-on manifest filename: the build, the package API and the workflow agree', () => {
    const gtkDir = fileURLToPath(new URL('../../gi-runtime-android-gtk/', import.meta.url));
    const read = (url) => readFileSync(fileURLToPath(new URL(url, import.meta.url)), 'utf8');

    it('the builder writes the file the package exports as manifestPath', async () => {
        const { manifestPath } = await import('../../gi-runtime-android-gtk/index.js');
        const script = readFileSync(`${gtkDir}scripts/build-gi-runtime-android-gtk.mjs`, 'utf8');
        const named = /manifestName:\s*'([^']+)'/.exec(script);
        assert.ok(named, 'the add-on spec names its manifest');
        assert.equal(join(gtkDir, 'platforms', 'android', named[1]), manifestPath);
    });

    it('release-prebuilds.yml reads that file after building the add-on, and the core file after the core', async () => {
        const { manifestPath } = await import('../../gi-runtime-android-gtk/index.js');
        const core = await import('../../gi-runtime-android/index.js');
        const yml = read('../../../../.github/workflows/release-prebuilds.yml');
        assert.ok(yml.includes(`"$PKG_GTK/platforms/android/${basename(manifestPath)}"`));
        assert.ok(yml.includes(`"$PKG/platforms/android/${basename(core.manifestPath)}"`));
    });

    it('the two packages never share a manifest filename', async () => {
        const { manifestPath } = await import('../../gi-runtime-android-gtk/index.js');
        const core = await import('../../gi-runtime-android/index.js');
        assert.notEqual(basename(manifestPath), basename(core.manifestPath));
    });
});
