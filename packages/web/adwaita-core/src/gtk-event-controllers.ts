// `Gtk.EventControllerFocus`, `Gtk.GestureDrag` and `Gtk.DropTarget`, renderer-free. A port attaches
// one through `widgetControllerMembers` (`gtk-platform.ts`) and hands the platform's events in
// through the optional members of {@link ControllerHost}. `Gtk.EventControllerKey` lives in
// `gtk-platform.ts`, because its handlers' return values decide where a key goes.
//
// A host without `listenFocus` / `listenDrag` cannot say the fact, so attaching the controller is
// refused by name. `Gtk.DropTarget` is the exception: on a platform nobody can drop a file on, a
// drop target GTK would never report to is simply quiet.
//
// Reference: gtk gtk/gtkeventcontrollerfocus.c, gtk/gtkgesturedrag.c, gtk/gtkdroptarget.c
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

import type { ShortcutController } from './gtk-shortcuts.js';

/** One step of a drag, in the widget's own coordinates. */
export interface HostDragEvent {
    readonly phase: 'begin' | 'update' | 'end' | 'cancel';
    readonly x: number;
    readonly y: number;
}

/** What a port's platform can say to the controllers of this module. */
export interface ControllerHost {
    /** Tells `handler` when the keyboard focus enters or leaves `widget` or something inside it. */
    listenFocus?(widget: object, handler: (inside: boolean) => void): () => void;
    /**
     * Follows one pointer over `widget`. `claim`, answered from `handler`, keeps a scroller around
     * the widget from taking the drag over (`Gtk.EventSequenceState.CLAIMED`).
     */
    listenDrag?(widget: object, handler: (event: HostDragEvent) => { claim: boolean }): () => void;
    /** Files dropped on `widget`. Absent where nothing can be dropped. */
    listenDrop?(widget: object, handler: (value: unknown, x: number, y: number) => boolean): () => void;
    /**
     * Runs `controller` for the keys its scope and propagation phase give it, until the returned
     * function is called. Both may change while it is attached, so the host reads them per key.
     */
    listenShortcuts?(widget: object, controller: ShortcutController): () => void;
}

/** `Gtk.EventSequenceState`. */
export const EventSequenceState = Object.freeze({ NONE: 0, CLAIMED: 1, DENIED: 2 } as const);

type Handler = (controller: never, ...args: never[]) => unknown;

/** The part of `Gtk.EventController` the controllers here share. */
export abstract class WidgetEventController {
    readonly #handlers = new Map<number, { signal: string; handler: Handler }>();
    #next = 1;
    #detach: (() => void) | null = null;
    #widget: object | null = null;

    protected abstract readonly typeName: string;
    protected abstract readonly signals: readonly string[];
    protected abstract listen(host: ControllerHost, widget: object): () => void;

    connect(signal: string, handler: (controller: this, ...args: never[]) => unknown): number {
        if (!this.signals.includes(signal)) throw new Error(`No signal '${signal}' on object '${this.typeName}'`);
        const id = this.#next++;
        this.#handlers.set(id, { signal, handler: handler as Handler });
        return id;
    }

    disconnect(id: number): void {
        if (!this.#handlers.delete(id)) throw new Error(`No handler with id ${id} is connected to ${this.typeName}`);
    }

    /** `gtk_event_controller_get_widget`. */
    get_widget(): object | null {
        return this.#widget;
    }

    /** Runs the handlers of `signal`; answers what each one returned. */
    protected run(signal: string, ...args: unknown[]): unknown[] {
        return Array.from(this.#handlers.values())
            .filter((entry) => entry.signal === signal)
            .map(({ handler }) => (handler as (...all: unknown[]) => unknown)(this, ...args));
    }

    /** @internal Moves the controller to `widget`, or takes it off for `null`. */
    static attach(controller: WidgetEventController, host: ControllerHost, widget: object | null): void {
        controller.#detach?.();
        controller.#detach = null;
        controller.#widget = widget;
        if (widget !== null) controller.#detach = controller.listen(host, widget);
    }
}

function needs<T>(listen: T | undefined, typeName: string): T {
    if (listen === undefined) throw new Error(`${typeName}: this platform does not report these events.`);
    return listen;
}

/** `Gtk.EventControllerFocus`: `enter` and `leave`. */
export class EventControllerFocus extends WidgetEventController {
    static readonly GTypeName: string = 'GtkEventControllerFocus';
    static readonly emittedSignals: readonly string[] = ['enter', 'leave'];
    protected readonly typeName = 'GtkEventControllerFocus';
    protected readonly signals = ['enter', 'leave'];
    #inside = false;

    /** `gtk_event_controller_focus_contains_focus`. */
    contains_focus(): boolean {
        return this.#inside;
    }

    protected listen(host: ControllerHost, widget: object): () => void {
        this.#inside = false;
        return needs(host.listenFocus, this.typeName).call(host, widget, (inside) => {
            if (inside === this.#inside) return;
            this.#inside = inside;
            this.run(inside ? 'enter' : 'leave');
        });
    }
}

/** `Gtk.GestureDrag`: `drag-begin (x, y)`, then `drag-update` and `drag-end` with the offset from there. */
export class GestureDrag extends WidgetEventController {
    static readonly GTypeName: string = 'GtkGestureDrag';
    static readonly emittedSignals: readonly string[] = ['drag-begin', 'drag-update', 'drag-end'];
    protected readonly typeName = 'GtkGestureDrag';
    protected readonly signals = ['drag-begin', 'drag-update', 'drag-end'];
    #start: { x: number; y: number } | null = null;
    #offset = { x: 0, y: 0 };
    #state: number = EventSequenceState.NONE;

    /** `gtk_gesture_set_state`: what happens to the sequence the running drag belongs to. */
    set_state(state: number): boolean {
        if (this.#start === null || this.#state === state) return false;
        this.#state = state;
        return true;
    }

    /** `gtk_gesture_drag_get_start_point`: `[active, x, y]`. */
    get_start_point(): [boolean, number, number] {
        return [this.#start !== null, this.#start?.x ?? 0, this.#start?.y ?? 0];
    }

    /** `gtk_gesture_drag_get_offset`: `[active, x, y]`. */
    get_offset(): [boolean, number, number] {
        return [this.#start !== null, this.#offset.x, this.#offset.y];
    }

    protected listen(host: ControllerHost, widget: object): () => void {
        return needs(host.listenDrag, this.typeName).call(host, widget, (event) => {
            this.#step(event);
            return { claim: this.#state === EventSequenceState.CLAIMED };
        });
    }

    #step({ phase, x, y }: HostDragEvent): void {
        if (phase === 'begin') {
            this.#start = { x, y };
            this.#offset = { x: 0, y: 0 };
            this.#state = EventSequenceState.NONE;
            this.run('drag-begin', x, y);
            return;
        }
        // A denied sequence is over for this gesture, whatever the pointer still does.
        if (this.#start === null || this.#state === EventSequenceState.DENIED) return;
        // A cancelled sequence reports no position; GTK ends it at the last one it knew.
        if (phase !== 'cancel') this.#offset = { x: x - this.#start.x, y: y - this.#start.y };
        this.run(phase === 'update' ? 'drag-update' : 'drag-end', this.#offset.x, this.#offset.y);
        if (phase !== 'update') this.#start = null;
    }
}

/** `Gtk.DropTarget`: `drop (value, x, y)`; quiet where the platform has nothing to drop. */
export class DropTarget extends WidgetEventController {
    protected readonly typeName = 'GtkDropTarget';
    protected readonly signals = ['accept', 'enter', 'motion', 'leave', 'drop'];
    readonly #actions: number;

    constructor(_type: unknown, actions: number) {
        super();
        this.#actions = actions;
    }

    static new(type: unknown, actions: number): DropTarget {
        return new DropTarget(type, actions);
    }

    get_actions(): number {
        return this.#actions;
    }

    protected listen(host: ControllerHost, widget: object): () => void {
        const stop = host.listenDrop?.(widget, (value, x, y) => this.run('drop', value, x, y).includes(true));
        return stop ?? (() => undefined);
    }
}
