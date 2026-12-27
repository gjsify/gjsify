// `Adw.Breakpoint` and `Adw.BreakpointCondition` for windows built in code.
//
// Of the breakpoints whose condition holds, the last one added is current, as in libadwaita; its
// setters are written and the previous one's are undone. The condition grammar is the core's.
//
// Reference: libadwaita src/adw-breakpoint.c, src/adw-breakpoint-bin.c
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

import {
    defineVerb,
    evaluateBreakpointCondition,
    parseBreakpointCondition,
    type BreakpointConditionNode,
} from '@gjsify/adwaita-core';
import { propertyOf } from '@gjsify/adwaita-core/tags';

import { observeAdaptiveSize } from '../breakpoints.js';
import { AdwBreakpointBin } from '../elements/adw-breakpoint-bin.js';
import { AdwApplicationWindow } from '../elements/adw-application-window.js';
import { AdwDialog } from '../elements/adw-dialog.js';
import { AdwWindow } from '../elements/adw-window.js';

export const BreakpointCondition = { parse: parseBreakpointCondition };

type Handler = (breakpoint: Breakpoint) => void;
type Setter = readonly [object: Record<string, unknown>, property: string, value: unknown];

export class Breakpoint {
    condition: BreakpointConditionNode | null;
    #setters: Setter[] = [];
    #originals: Setter[] = [];
    #handlers: Array<readonly [signal: 'apply' | 'unapply', handler: Handler] | null> = [];

    constructor(properties: { condition?: BreakpointConditionNode | string | null } = {}) {
        const { condition = null } = properties;
        this.condition = typeof condition === 'string' ? parseBreakpointCondition(condition) : condition;
    }

    static new(condition: BreakpointConditionNode | string): Breakpoint {
        return new Breakpoint({ condition });
    }

    add_setter(object: object, property: string, value: unknown): void {
        const target = object as Record<string, unknown>;
        const member = propertyOf(property);
        if (!(member in target)) throw new TypeError(`No property ${property} on ${String(object)}`);
        this.#setters.push([target, member, value]);
    }

    connect(signal: string, handler: Handler): number {
        if (signal !== 'apply' && signal !== 'unapply') throw new Error(`No signal '${signal}' on Adw.Breakpoint`);
        return this.#handlers.push([signal, handler]);
    }

    disconnect(id: number): void {
        this.#handlers[id - 1] = null;
    }

    #emit(signal: 'apply' | 'unapply'): void {
        for (const entry of this.#handlers) if (entry?.[0] === signal) entry[1](this);
    }

    /** Write the setters, remembering what they replace. */
    apply(): void {
        this.#originals = this.#setters.map(([object, property]) => [object, property, object[property]]);
        for (const [object, property, value] of this.#setters) object[property] = value;
        this.#emit('apply');
    }

    unapply(): void {
        for (const [object, property, value] of this.#originals.reverse()) object[property] = value;
        this.#originals = [];
        this.#emit('unapply');
    }
}

const ADDED = new WeakMap<HTMLElement, { all: Breakpoint[]; current: Breakpoint | null }>();

function addBreakpoint(this: HTMLElement, breakpoint: Breakpoint): void {
    let added = ADDED.get(this);
    if (added) {
        added.all.push(breakpoint);
        // The box has not changed, so the observer will not ask again by itself.
        select(this, { width: this.offsetWidth, height: this.offsetHeight });
        return;
    }
    added = { all: [breakpoint], current: null };
    ADDED.set(this, added);
    // Observes the widget itself, so it goes when the widget does.
    observeAdaptiveSize(this, (size) => select(this, size));
}

function select(widget: HTMLElement, size: { width: number; height: number }): void {
    const added = ADDED.get(widget);
    // An unrendered box measures 0×0, which would satisfy every `max-width`.
    if (!added || (size.width === 0 && size.height === 0)) return;
    const holds = ({ condition }: Breakpoint) => condition !== null && evaluateBreakpointCondition(condition, size);
    const next = [...added.all].reverse().find(holds) ?? null;
    if (next === added.current) return;
    added.current?.unapply();
    added.current = next;
    next?.apply();
}

export function installBreakpoints(): void {
    for (const klass of [AdwWindow, AdwApplicationWindow, AdwDialog, AdwBreakpointBin]) {
        defineVerb(klass.prototype, 'add_breakpoint', addBreakpoint);
    }
}
