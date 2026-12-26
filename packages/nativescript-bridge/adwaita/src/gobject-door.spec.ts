// ADR 0096 on this port: `GObject.registerClass` held to `GOBJECT_VECTORS` through the real tree
// builder, and one class written the GNOME way, built from a `.blp`. On the TREES entry for the
// reason `grid-layout.spec.ts` gives.

import {
    bindProperties,
    type GObjectConstructor,
    type GObjectInstance,
    type GObjectNamespace,
    HandledAccumulator,
} from '@gjsify/adwaita-core';
import { driveGObjectVectors, type SharedTreeNode } from '@gjsify/adwaita-core/conformance';
import { describe, expect, it } from '@gjsify/unit';

import { build } from './builder/index.js';
import * as GObject from './namespace/gobject.js';
import * as Adw from './namespace/adw.js';
import * as Gdk from './namespace/gdk.js';
import * as Gtk from './namespace/gtk.js';

import hexdumpTree from './gobject-door.blp?shared-tree';
import siblingsTree from './gobject-siblings.blp?shared-tree';

/** This port has no `Gtk.Switch`; `Gtk.ToggleButton` is the widget with `active` and `notify::active`. */
function withToggle(node: SharedTreeNode): SharedTreeNode {
    return {
        ...node,
        tag: node.tag === 'GtkSwitch' ? 'GtkToggleButton' : node.tag,
        children: node.children?.map(withToggle),
    };
}

export const AdwGObjectDoorNsTest = async () => {
    await driveGObjectVectors(
        {
            name: 'adwaita-nativescript',
            isOracle: false,
            GObject: GObject as unknown as GObjectNamespace,
            Widget: Gtk.Box as unknown as GObjectConstructor,
            template: (source) => withToggle(source.tree),
            bind: (source, sourceProperty, target, targetProperty, flags) => {
                bindProperties(source, sourceProperty, target, targetProperty, flags);
            },
        },
        { describe, it, expect },
    );

    await describe('adwaita-nativescript: a GNOME component class (ADR 0096 § 3)', async () => {
        await it('builds its template under `new`, installs the internal children and runs the bind both ways', () => {
            const seen: string[] = [];
            class GoNsHexdump extends Adw.Bin {
                declare _toggle: Gtk.ToggleButton;
                declare _copyButton: Gtk.Button;
                declare enabled: boolean;
                declare code: string;
                constructor(params?: Record<string, unknown>) {
                    super(params as never);
                    seen.push(`after super:${typeof this._copyButton}`);
                }
                onCopy(): void {
                    seen.push('copy');
                }
            }
            GObject.registerClass(
                {
                    GTypeName: 'GoNsHexdump',
                    Template: hexdumpTree,
                    InternalChildren: ['toggle', 'copyButton'],
                    Properties: {
                        code: GObject.ParamSpec.string('code', '', '', GObject.ParamFlags.READWRITE, ''),
                        enabled: GObject.ParamSpec.boolean('enabled', '', '', GObject.ParamFlags.READWRITE, false),
                    },
                },
                GoNsHexdump,
            );

            const hexdump = new GoNsHexdump({ code: 'ff' });
            expect(seen.join()).toBe('after super:object');
            expect(hexdump.code).toBe('ff');
            expect(hexdump instanceof Adw.Bin).toBe(true);

            expect(hexdump._toggle.active).toBe(false);
            hexdump.enabled = true;
            expect(hexdump._toggle.active).toBe(true);
            hexdump._toggle.active = false;
            expect(hexdump.enabled).toBe(false);

            hexdump._copyButton.emit('clicked');
            expect(seen.join()).toBe('after super:object,copy');
        });

        await it('reaches the objects written beside the template through InternalChildren, outside its children', () => {
            class GoNsPeer extends Adw.Bin {
                declare title: string;
            }
            GObject.registerClass(
                {
                    GTypeName: 'GoNsPeer',
                    Properties: {
                        title: GObject.ParamSpec.string('title', '', '', GObject.ParamFlags.READWRITE, 'first'),
                    },
                },
                GoNsPeer,
            );
            class GoNsSiblings extends Adw.Bin {
                declare _unsavedChangesDialog: Adw.AlertDialog;
                declare _peer: GoNsPeer;
                declare _caption: Gtk.Label;
            }
            GObject.registerClass(
                {
                    GTypeName: 'GoNsSiblings',
                    Template: siblingsTree,
                    InternalChildren: ['unsavedChangesDialog', 'peer', 'caption'],
                },
                GoNsSiblings,
            );

            const host = new GoNsSiblings();
            expect(host._unsavedChangesDialog instanceof Adw.AlertDialog).toBe(true);
            expect(host._unsavedChangesDialog.heading).toBe('Save changes?');
            expect(host._peer instanceof GoNsPeer).toBe(true);
            // Independent objects, as in GTK: neither is a child of the template widget.
            expect(host.getViewById('peer')).toBe(undefined);
            expect(host._peer.parent == null).toBe(true);
            // A template child names a sibling by id, and follows it.
            expect(host._caption.label).toBe('first');
            host._peer.title = 'second';
            expect(host._caption.label).toBe('second');
        });

        await it("answers a named breakpoint as the window's current-breakpoint", () => {
            class GoNsAdaptive extends Adw.ApplicationWindow {
                declare _phone: Adw.Breakpoint;
            }
            GObject.registerClass(
                {
                    GTypeName: 'GoNsAdaptive',
                    Template: {
                        tag: 'AdwApplicationWindow',
                        template: 'GoNsAdaptive',
                        breakpoints: [
                            { condition: 'max-width: 860sp', setters: [] },
                            { id: 'phone', condition: 'max-width: 480px', setters: [] },
                        ],
                        children: [{ tag: 'GtkBox', slot: 'content' }],
                    },
                    InternalChildren: ['phone'],
                },
                GoNsAdaptive,
            );
            const window = new GoNsAdaptive();
            expect(window._phone instanceof Adw.Breakpoint).toBe(true);
            expect(window.get_current_breakpoint()).toBe(null);
            let emitted = 0;
            window.connect('notify::current-breakpoint', () => emitted++);
            const feed = (width: number): void => {
                window.getActualSize = () => ({ width, height: 800 });
                window.notify({ eventName: 'layoutChanged', object: window });
            };
            feed(400);
            expect(window.get_current_breakpoint() === window._phone).toBe(true);
            feed(420);
            expect(emitted).toBe(1);
            feed(700);
            expect(window.get_current_breakpoint() !== window._phone).toBe(true);
            expect(window.get_current_breakpoint() !== null).toBe(true);
            feed(1200);
            expect(window.get_current_breakpoint()).toBe(null);
            expect(emitted).toBe(3);
        });

        await it('exports the string Value of the subset', () => {
            const value = new GObject.Value().init(GObject.TYPE_STRING);
            value.set_string('x');
            expect(value.get_string()).toBe('x');
        });

        await it('puts get_display and get_clipboard on a registered class', () => {
            class GoNsDisplay extends Adw.Bin {}
            GObject.registerClass({ GTypeName: 'GoNsDisplay' }, GoNsDisplay);
            const widget = new GoNsDisplay() as unknown as { get_display(): unknown; get_clipboard(): unknown };
            expect(widget.get_display()).toBe(Gdk.Display.get_default());
            expect(widget.get_clipboard()).toBe(Gdk.Display.get_default().get_clipboard());
        });

        await it("folds a registered window's close-request handler into the accumulator", () => {
            class GoNsCloseable extends Adw.Window {}
            GObject.registerClass({ GTypeName: 'GoNsCloseable' }, GoNsCloseable);
            const window = new GoNsCloseable();
            const ran: string[] = [];
            window.connect('close-request', () => {
                ran.push('first');
                return true;
            });
            window.connect('close-request', () => {
                ran.push('second');
                return false;
            });
            const accumulator = new HandledAccumulator();
            (window as unknown as { notify(data: object): void }).notify({
                eventName: 'close-request',
                object: window,
                accumulator,
            });
            expect(accumulator.stopped).toBe(true);
            expect(ran.join()).toBe('first');
        });

        await it('refuses a bind flag and `template` as a source when no template instance is present', () => {
            const bound = (
                source: string,
                flags: ('bidirectional' | 'inverted' | 'no-sync-create')[],
            ): SharedTreeNode => ({
                tag: 'GtkBox',
                children: [
                    { tag: 'GtkToggleButton', id: 'source' },
                    { tag: 'GtkToggleButton', bindings: { active: { source, property: 'active', flags } } },
                ],
            });
            expect(() => build(bound('source', ['bidirectional']))).toThrow('plain form only');
            expect(() => build(bound('template', []))).toThrow("id 'template'");
        });
    });
};
