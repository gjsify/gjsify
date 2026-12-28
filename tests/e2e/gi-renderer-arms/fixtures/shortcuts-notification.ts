// The rest of a desktop application's window code (#2896): shortcuts with their triggers and actions, a
// status page with a spinner, and a notification. Without a Notification API sending one is refused by name.
import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio?version=2.0';
import Gtk from 'gi://Gtk?version=4.0';

export const kind = typeof Gtk.ShortcutController;

export async function exercise(): Promise<Record<string, unknown>> {
    const controller = new Gtk.ShortcutController();
    controller.scope = Gtk.ShortcutScope.GLOBAL;
    controller.add_shortcut(
        new Gtk.Shortcut({
            trigger: Gtk.ShortcutTrigger.parse_string('<Control>s|F2'),
            action: Gtk.ShortcutAction.parse_string('action(win.save)'),
        }),
    );
    const shortcut = controller.get_item(0) as Gtk.Shortcut | null;
    const trigger = Gtk.KeyvalTrigger.new(Gdk.KEY_s, Gdk.ModifierType.CONTROL_MASK);

    const notification = Gio.Notification.new('Title');
    notification.set_priority(Gio.NotificationPriority.HIGH);
    notification.set_default_action('app.open::file');
    let refusal = '';
    const app = new Adw.Application({ application_id: 'org.gjsify.e2e.Notify' });
    app.connect('activate', () => {
        try {
            app.send_notification('one', notification);
        } catch (error) {
            refusal = (error as Error).message;
        }
    });
    await app.runAsync([]);
    return {
        trigger: shortcut?.trigger?.to_string(),
        action: shortcut?.action?.to_string(),
        isTrigger: trigger instanceof Gtk.ShortcutTrigger,
        spinner: Adw.SpinnerPaintable.new(null).get_intrinsic_aspect_ratio(),
        refusesToSend: refusal.includes('send_notification()'),
    };
}
