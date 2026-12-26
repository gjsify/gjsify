// `gi://Pango` and the desktop members of `gi://GLib` answered by the renderer.
import GLib from 'gi://GLib?version=2.0';
import Pango from 'gi://Pango?version=1.0';

export const kind = typeof GLib.DateTime.new_now_local;

export async function exercise(): Promise<Record<string, unknown>> {
    let refusal = '';
    try {
        void (Pango as unknown as Record<string, unknown>).Layout;
    } catch (error) {
        refusal = (error as Error).message;
    }
    return {
        end: Pango.EllipsizeMode.END,
        decoded: Array.from(GLib.base64_decode('aGk=')),
        type: GLib.VariantType.new('s').dup_string(),
        refusesLayout: refusal.includes('Layout'),
    };
}
