// THE GATE: a Priel widget, constructed and shown on a real display.
// Needs a Wayland/X display; run under `dev/headless-run` (werkstatt) or the CI's
// private mutter. Exits 77 (meson: skipped) only when no display exists AT ALL,
// so a green run on a runner without one cannot read as a pass — CI sets
// GJSIFY_PRIEL_REQUIRE_DISPLAY=1 to turn that skip into a failure.

import GLib from 'gi://GLib?version=2.0';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import Priel from 'gi://Priel?version=0';
import system from 'system';

if (!Gtk.init_check()) {
    console.log('widget: no display');
    if (GLib.getenv('GJSIFY_PRIEL_REQUIRE_DISPLAY') === '1') throw new Error('FAIL: no display, and one is required');
    system.exit(77);
}
Adw.init();

const loop = new GLib.MainLoop(null, false);
const chip = new Priel.FilterChip({ label: 'Unread' });
const pane = new Priel.AdaptivePane();
const bar = new Priel.ComposerBar();
if (chip.label !== 'Unread') throw new Error('FAIL: FilterChip.label did not round-trip');
if (!(bar.entry instanceof Priel.MessageEntry)) throw new Error('FAIL: ComposerBar.entry is not a MessageEntry');

const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6 });
box.append(chip);
box.append(bar);
const window = new Adw.Window({ content: box, default_width: 360, default_height: 200 });
window.present();

// "shown" is measured, not assumed: the widget is mapped and has been allocated.
let result = 1;
GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1500, () => {
    const mapped = chip.get_mapped() && bar.get_mapped();
    const sized = chip.get_width() > 0 && bar.get_width() > 0;
    console.log(
        `widget: mapped=${mapped} chip=${chip.get_width()}x${chip.get_height()} bar=${bar.get_width()}x${bar.get_height()}`,
    );
    result = mapped && sized ? 0 : 1;
    loop.quit();
    return GLib.SOURCE_REMOVE;
});
loop.run();
void pane;
if (result !== 0) throw new Error('FAIL: Priel widgets were not shown');
console.log('widget: Priel.FilterChip and Priel.ComposerBar shown');
