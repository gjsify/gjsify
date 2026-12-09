// The shipped PAIR under GJS: `Priel-0.typelib` resolving, and the library it names
// by bare leaf opening from beside it. No display is needed: reading `$gtype`
// runs the type-init function out of libpriel-0.so.
//
// Run by meson with GI_TYPELIB_PATH/LD_LIBRARY_PATH pointing at the build directory.

import Priel from 'gi://Priel?version=0';

function assert(ok, what) {
    if (!ok) throw new Error(`FAIL: ${what}`);
    console.log(`  ok  ${what}`);
}

const classes = ['SwipeBin', 'RefreshView', 'MessageEntry', 'ComposerBar', 'FilterChip', 'AdaptivePane'];
for (const name of classes) {
    assert(typeof Priel[name]?.$gtype === 'object', `Priel.${name} registers its GType from libpriel-0.so`);
}
assert(typeof Priel.VERSION_S === 'string' && Priel.VERSION_S.length > 0, `Priel.VERSION_S is ${Priel.VERSION_S}`);
console.log('load-typelib: Priel-0.typelib resolved and libpriel-0.so opened beside it');
