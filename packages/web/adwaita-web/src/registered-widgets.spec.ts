// What a class of an application needs from `GObject.registerClass` once there are many of them: the
// rules of its base without a copy per class, the properties and breakpoints of its template, and a
// plain word when one of its names is already taken by the element it is.
//
// Reference: refs/gtk/gtk/gtkbuilder.c, refs/libadwaita/src/adw-breakpoint.c
// Copyright (c) GNOME contributors (GTK, libadwaita). LGPLv2.1+.
import { parseBlueprint, projectToSharedNode } from '@gjsify/blueprint';
import type { SharedTreeNode } from '@gjsify/adwaita-core/conformance';
import { describe, expect, it } from '@gjsify/unit';

import { Adw as AdwElements, GObject, Gtk as GtkElements } from './index.js';

const Adw = AdwElements as any;
const Gtk = GtkElements as any;

function tree(body: string): SharedTreeNode {
    const { node, lost } = projectToSharedNode(
        parseBlueprint(`using Gtk 4.0;\nusing Adw 1;\n\n${body}\n`, 'registered-widgets.spec.blp'),
    );
    if (lost.length > 0) throw new Error(`the projection dropped ${lost.map((loss) => loss.kind).join(', ')}`);
    return node as SharedTreeNode;
}

function register(name: string, base: any, body?: string, children: string[] = [], members: object = {}): any {
    const klass = { [name]: class extends base {} }[name] as any;
    Object.defineProperties(klass.prototype, Object.getOwnPropertyDescriptors(members));
    const info: Record<string, unknown> = { GTypeName: name, InternalChildren: children };
    if (body !== undefined) info.Template = tree(`template $${name} : ${body}`);
    GObject.registerClass(info as never, klass as never);
    return klass;
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

async function until(done: () => boolean): Promise<boolean> {
    for (let frame = 0; frame < 30 && !done(); frame++) await nextFrame();
    return done();
}

/** Every rule of the page, nested ones included, and the length of their selectors. */
function rules(): { count: number; length: number } {
    let count = 0;
    let length = 0;
    const walk = (list: CSSRuleList): void => {
        for (const rule of Array.from(list)) {
            count++;
            if (rule instanceof CSSStyleRule) length += rule.selectorText.length;
            if ('cssRules' in rule) walk((rule as CSSGroupingRule).cssRules);
        }
    };
    for (const sheet of [...Array.from(document.styleSheets), ...document.adoptedStyleSheets]) walk(sheet.cssRules);
    return { count, length };
}

export const RegisteredWidgetsTest = async () => {
    await describe('adwaita-web: the rules of a registered class', async () => {
        await it('gives a subclass the box model of its base', () => {
            const Klass = register('RwStyled', Gtk.Box);
            const [own, base] = [new Klass(), new Gtk.Box()];
            document.body.append(own, base);
            expect(getComputedStyle(own).display).toBe(getComputedStyle(base).display);
            expect(getComputedStyle(own).flexDirection).toBe(getComputedStyle(base).flexDirection);
            own.remove();
            base.remove();
        });

        await it('adds nothing to the stylesheet for the next class of the same base', () => {
            const show = (klass: any) => {
                const el = new klass();
                document.body.append(el);
                el.remove();
            };
            show(register('RwFirst', Gtk.Box));
            const before = rules();
            for (let index = 0; index < 20; index++) show(register(`RwNext${index}`, Gtk.Box));
            expect(rules()).toStrictEqual(before);
        });

        await it('reaches the rules a stylesheet brings later, for a class of another base', () => {
            const sheet = document.createElement('style');
            sheet.textContent = 'gtk-separator { outline-width: 7px; outline-style: solid }';
            document.head.append(sheet);
            const el = new (register('RwLater', Gtk.Separator))();
            document.body.append(el);
            expect(getComputedStyle(el).outlineWidth).toBe('7px');
            el.remove();
            sheet.remove();
        });
    });

    await describe('adwaita-web: the properties of a template', async () => {
        await it('has them from the constructor on, and does not write them again', () => {
            const Klass = register('RwHidden', Adw.Bin, 'Adw.Bin { visible: false; tooltip-text: "Fixed"; }');
            const el = new Klass();
            expect(el.visible).toBe(false);
            el.visible = true;
            document.body.append(el);
            expect(el.visible).toBe(true);
            expect(getComputedStyle(el).display).not.toBe('none');
            el.remove();
        });

        await it('names a widget by the instance, not by an id of the document', async () => {
            const Klass = register(
                'RwSwitched',
                Adw.Bin,
                `Adw.Bin {
                    child: Gtk.Box {
                        Adw.InlineViewSwitcher switcher { stack: pages; }
                        Adw.ViewStack pages {
                            Adw.ViewStackPage { name: "one"; title: "One"; child: Gtk.Label { label: "1"; }; }
                            Adw.ViewStackPage { name: "two"; title: "Two"; child: Gtk.Label { label: "2"; }; }
                        }
                    };
                }`,
                ['switcher', 'pages'],
            );
            const [first, second] = [new Klass(), new Klass()];
            document.body.append(first, second);
            expect(first._switcher.stack).toBe(first._pages);
            expect(second._switcher.stack).toBe(second._pages);
            const toggles = () => [...second._switcher.querySelectorAll('.adw-inline-view-switcher-toggle')];
            expect(await until(() => toggles().length === 2)).toBe(true);
            (toggles()[1] as HTMLElement).click();
            expect(second._pages.visible_child_name ?? second._pages.visibleChildName).toBe('two');
            expect(first._pages.visible_child_name ?? first._pages.visibleChildName).toBe('one');
            first.remove();
            second.remove();
        });

        await it('puts a breakpoint into force and tells it to the window', async () => {
            const Klass = register(
                'RwNarrow',
                Adw.BreakpointBin,
                `Adw.BreakpointBin {
                    Adw.Breakpoint narrow {
                        condition ("max-width: 400sp")
                        setters { caption.label: "narrow"; }
                    }
                    child: Gtk.Label caption { label: "wide"; };
                }`,
                ['caption', 'narrow'],
            );
            const host = document.createElement('div');
            host.style.cssText = 'width: 700px; height: 200px';
            const el = new Klass();
            let told = 0;
            el.connect('notify::current-breakpoint', () => told++);
            host.append(el);
            document.body.append(host);
            await nextFrame();
            expect(el.get_current_breakpoint()).toBe(null);
            host.style.width = '300px';
            expect(await until(() => el._caption.label === 'narrow')).toBe(true);
            expect(el.get_current_breakpoint()).toBe(el._narrow);
            expect(told).toBe(1);
            host.style.width = '700px';
            expect(await until(() => el._caption.label === 'wide')).toBe(true);
            expect(el.get_current_breakpoint()).toBe(null);
            host.remove();
        });
    });

    await describe('adwaita-web: a name the element has already', async () => {
        await it('refuses a method that would replace one of the element', () => {
            const members = { append() {} };
            expect(() => register('RwAppend', Adw.Bin, undefined, [], members)).toThrow('RwAppend.append()');
        });

        await it('takes an accessor of the same name, which is how a property is written', () => {
            const members = {
                get title() {
                    return 'own';
                },
            };
            expect(new (register('RwTitle', Adw.Bin, undefined, [], members))().title).toBe('own');
        });
    });
};
