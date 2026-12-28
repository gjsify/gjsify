// AdwAlertDialog — a Libadwaita-style alert dialog for NativeScript.
//
// The RESPONSE MODEL — the response registry (`add_response` id/label/appearance/
// enabled), the default/close-response semantics, the OK/cancel/neutral ordering,
// the action-sheet threshold, and the resolve-to-chosen-id contract — is HEADLESS
// and lives in `@gjsify/adwaita-core` (ADR 0004) as {@link AdwAlertResponses};
// this class composes it and keeps only the NativeScript binding: mapping to the
// platform's native `confirm()` (≤3 responses) / `action()` (>3) and emitting the
// `response` signal. Mirrors `Adw.AlertDialog`: `heading`, `body`,
// `add_response(id, label)`, `connect('response', (dialog, id) => …)`, `present(parent)`.
//
// THE GJS FORM RUNS AS WRITTEN: `new Adw.AlertDialog({ heading, close_response,
// default_response })` — the bag takes GJS's snake_case spelling — and a `response` handler receives
// the chosen id as its second argument, as `AdwAlertDialog::response` hands it over.
//
// FIDELITY: approximated by design. There is NO custom in-app modal here — the NS
// platform alert/action sheet is used so the dialog looks like the user's OS
// (native Material / UIKit chrome), NOT a pixel-identical libadwaita dialog. This
// is the honest, on-platform choice (the same substitution `AdwComboRow` makes for
// its chooser): blur/scrim/rounded-card styling are the OS's, response BUTTONS and
// the resolve-to-chosen-id contract are faithful to `Adw.AlertDialog`. The
// `confirm()` path supports up to three responses (OK / neutral / cancel); more
// than three fall back to an `action()` sheet. Response `appearance` (suggested/
// destructive) and `enabled` are TRACKED in the headless model but not rendered —
// the native sheet treats all rows equally (a browser / GTK renderer would honour
// them).
//
// Visual spec ported from `@gjsify/adwaita-web`'s `adw-alert-dialog`.
// Reference: refs/libadwaita/src/stylesheet/widgets/_message-dialog.scss (dialog.alert)
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

import { action, confirm, Observable, type EventData, type View } from '@nativescript/core';
import { AdwAlertResponses, AsyncResult, dialogError, runAsync } from '@gjsify/adwaita-core';
import type { AdwResponseAppearance, AdwResponseOptions, AsyncReadyCallback } from '@gjsify/adwaita-core';
import { responseAppearance } from './adw-enums.js';
import { AlertDialogCard } from './alert-dialog-card.js';
import { builderSlotsOf } from './builder-slots.js';
import { applyConstructProps, type ConstructProps } from './construct-props.js';
import { handlerArguments, withSignals, type SignalArguments } from './signals.js';

// Re-export the headless response model + its types so existing consumers keep
// importing them from `@gjsify/adwaita-nativescript` unchanged.
export { AdwAlertResponses } from '@gjsify/adwaita-core';
export type {
    AdwAlertResponse,
    AdwResponseAppearance,
    AdwResponseOptions,
    OrderedConfirmResponses,
} from '@gjsify/adwaita-core';

export class AdwAlertDialog extends withSignals(Observable) {
    static readonly GTypeName: string = 'AdwAlertDialog';

    static override readonly emittedSignals: readonly string[] = [...super.emittedSignals, 'response'];

    static readonly signalArguments: SignalArguments = {
        response: (data) => (data as { args?: unknown[] }).args ?? [],
    };

    static readonly builderSlots: readonly string[] = builderSlotsOf(['extra-child'], 'extra-child');
    static readonly builderReferences: readonly string[] = ['focusWidget'];

    /** `Adw.Dialog:focus-widget` — held; on a phone the person's tap decides what has the focus. */
    focusWidget: View | null = null;

    /** The headless response registry + ordering + resolution (ADR 0004). */
    private readonly _responses: AdwAlertResponses;
    private _extraChild: View | null = null;
    /** The card on screen, where the port draws the dialog itself. */
    private _card: AlertDialogCard | null = null;
    /** Whoever waits for the next answer beside `response`. */
    private readonly _waiting = new Set<(response: string) => void>();

    /**
     * `adw_alert_dialog_new(heading, body)`'s positional pair, or GJS's construct bag
     * `new Adw.AlertDialog({ heading, body })` as the only argument — the form a GJS author
     * writes and the one the shared-tree builder hands every value object it builds.
     */
    constructor(
        headingOrProps: string | ConstructProps<AdwAlertDialog> = '',
        body = '',
        props?: ConstructProps<AdwAlertDialog>,
    ) {
        super();
        const positional = typeof headingOrProps === 'string';
        this._responses = new AdwAlertResponses(positional ? headingOrProps : '', body);
        // The bag arrives in one of two positions; the one call below applies whichever it was.
        if (!positional) props = headingOrProps;

        applyConstructProps(this, props);
    }

    /** The dialog heading (title). */
    get heading(): string {
        return this._responses.heading;
    }

    set heading(value: string) {
        this._responses.heading = value;
    }

    /** The dialog body text. */
    get body(): string {
        return this._responses.body;
    }

    set body(value: string) {
        this._responses.body = value;
    }

    /**
     * `AdwAlertDialog::response` hands its handler the chosen id, `(dialog, response)`; every other
     * signal keeps the mixin's `(self, data)` shape.
     */
    override connect(eventName: string, callback: (self: this, data: EventData) => unknown): number;
    override connect(eventName: 'response', callback: (self: this, response: string) => unknown): number;
    override connect(eventName: string, callback: (self: this, data: never) => unknown): number {
        if (eventName !== 'response')
            return super.connect(eventName, callback as (self: this, data: EventData) => unknown);
        return super.connect(eventName, (self, data) =>
            (callback as (self: this, ...args: unknown[]) => unknown)(self, ...handlerArguments(self, eventName, data)),
        );
    }

    /** Register a response button — `adw_alert_dialog_add_response`; `id` is what the `response` signal carries. */
    add_response(id: string, label: string, options?: AdwResponseOptions): void {
        this._responses.addResponse(id, label, options);
    }

    /**
     * Register many responses at once (`id, label, id, label, …`).
     *
     * Keeps its own name: the C counterpart `adw_alert_dialog_add_responses` is varargs,
     * which introspection skips, so no GJS caller has a spelling of it to converge on.
     */
    addResponses(...idLabelPairs: string[]): void {
        this._responses.addResponses(...idLabelPairs);
    }

    /** `adw_alert_dialog_remove_response`. */
    remove_response(id: string): void {
        this._responses.removeResponse(id);
    }

    /** `adw_alert_dialog_has_response`. */
    has_response(id: string): boolean {
        return this._responses.hasResponse(id);
    }

    /** `adw_alert_dialog_get_response_label`; `null` for an unknown id. */
    get_response_label(id: string): string | null {
        return this._responses.responses.find((r) => r.id === id)?.label ?? null;
    }

    /** `adw_alert_dialog_set_response_label`; an unknown id is warned about and ignored, as libadwaita does. */
    set_response_label(id: string, label: string): void {
        if (!this._responses.hasResponse(id)) {
            console.warn(
                `[AdwAlertDialog] Trying to set label on a response with id '${id}', but such a response does not exist`,
            );
            return;
        }
        this._responses.addResponse(id, label);
    }

    /** Set a registered response's emphasis — `adw_alert_dialog_set_response_appearance`. */
    set_response_appearance(id: string, appearance: AdwResponseAppearance | number): void {
        this._responses.setResponseAppearance(id, responseAppearance(appearance));
    }

    /** A registered response's emphasis — `adw_alert_dialog_get_response_appearance`; `'default'` for an unknown id. */
    get_response_appearance(id: string): AdwResponseAppearance {
        return this._responses.getResponseAppearance(id);
    }

    /** Enable/disable a registered response — `adw_alert_dialog_set_response_enabled`. */
    set_response_enabled(id: string, enabled: boolean): void {
        this._responses.setResponseEnabled(id, enabled);
        this._card?.setEnabled(id, enabled);
    }

    /** Whether a registered response is enabled — `adw_alert_dialog_get_response_enabled`; `true` for an unknown id. */
    get_response_enabled(id: string): boolean {
        return this._responses.getResponseEnabled(id);
    }

    /** The default (emphasised) response id, used as the OK button in `confirm()`. */
    get defaultResponse(): string | null {
        return this._responses.defaultResponse;
    }

    set defaultResponse(id: string | null) {
        this._responses.defaultResponse = id;
    }

    /** `adw_alert_dialog_get_default_response`. */
    get_default_response(): string | null {
        return this._responses.defaultResponse;
    }

    /** `adw_alert_dialog_set_default_response`. */
    set_default_response(id: string | null): void {
        this._responses.defaultResponse = id;
    }

    /** The response id used when the dialog is dismissed without a choice. */
    get closeResponse(): string {
        return this._responses.closeResponse;
    }

    set closeResponse(id: string) {
        this._responses.closeResponse = id;
    }

    /** `adw_alert_dialog_get_close_response`. */
    get_close_response(): string {
        return this._responses.closeResponse;
    }

    /** `adw_alert_dialog_set_close_response`. */
    set_close_response(id: string): void {
        this._responses.closeResponse = id;
    }

    /** The registered responses. */
    get responses(): AdwAlertResponses['responses'] {
        return this._responses.responses;
    }

    /** `Adw.AlertDialog:extra-child` — a widget between the body and the buttons. */
    get extraChild(): View | null {
        return this._extraChild;
    }

    set extraChild(view: View | null) {
        this._extraChild = view ?? null;
    }

    /** `extra-child: …` in a `.blp`, and a bare child, which upstream takes for the same. */
    _addChildFromBuilder(_name: string, view: View): void {
        this.extraChild = view;
    }

    /**
     * `adw_dialog_present(dialog, parent)`: show the dialog and emit `response` with the
     * chosen id (or {@link closeResponse} on dismissal). Returns nothing, as `adw_dialog_present`
     * does; the choice arrives through `response` alone.
     *
     * The platform's own dialog holds text and buttons and nothing else: a native `confirm()` for
     * up to three responses, an `action()` sheet above that, both app-modal, so `parent` places
     * nothing. With an {@link extraChild} the port draws the card itself, in `parent`'s window.
     */
    present(parent?: unknown): void {
        this._ask(parent).then(
            (chosen) => this._answer(chosen),
            (error: unknown) => console.error('[AdwAlertDialog] the native dialog failed:', error),
        );
    }

    /** `adw_alert_dialog_choose`: present, and hand `callback` the answer besides `response`. */
    choose(parent: unknown, cancellable: unknown, callback: AsyncReadyCallback): void {
        // Asked again while it is open (Enter in the extra child): the default answer, as GTK's
        // default widget gives.
        if (this._card !== null) {
            this._card.respond(this.defaultResponse ?? this.closeResponse);
            return;
        }
        const work = (): Promise<string> =>
            new Promise((resolve) => {
                const waiter = (response: string): void => {
                    this._waiting.delete(waiter);
                    resolve(response);
                };
                this._waiting.add(waiter);
                this.present(parent);
            });
        runAsync(this, 'choose', cancellable, callback, work, dialogError);
    }

    /** `adw_alert_dialog_choose_finish`: the id of the response, {@link closeResponse} when dismissed. */
    choose_finish(result: unknown): string {
        return AsyncResult.take(result, this, 'choose') as string;
    }

    /** `adw_dialog_close`: answers {@link closeResponse}. The platform's own dialog cannot be taken back. */
    close(): boolean {
        if (this._card === null) return false;
        this._card.respond(this.closeResponse);
        return true;
    }

    private _ask(parent: unknown): Promise<string> {
        if (this._extraChild === null)
            return this._responses.usesActionSheet ? this._presentAction() : this._presentConfirm();
        const card = new AlertDialogCard(this, this._extraChild);
        this._card = card;
        return card.ask(parent as View | null).finally(() => {
            this._card = null;
        });
    }

    private _answer(chosen: string): void {
        this.notify({ eventName: 'response', object: this, args: [chosen] });
        for (const waiter of this._waiting) waiter(chosen);
    }

    private async _presentConfirm(): Promise<string> {
        // Core assigns the slots (default→OK, close→cancel, the third→neutral); this maps the
        // native `confirm()` tri-state back onto them.
        const ordered = this._responses.orderResponses();
        const result = await confirm({
            title: this._responses.heading || undefined,
            message: this._responses.body || undefined,
            okButtonText: ordered.ok?.label,
            cancelButtonText: ordered.cancel?.label,
            neutralButtonText: ordered.neutral?.label,
            cancelable: true,
        });
        // confirm resolves true (OK) / false (cancel|dismiss) / undefined (neutral).
        if (result === true) return this._responses.resolveById(ordered.ok?.id);
        if (result === false) return this._responses.resolveById(ordered.cancel?.id);
        if (result === undefined) return this._responses.resolveById(ordered.neutral?.id);
        return this._responses.closeResponse;
    }

    private async _presentAction(): Promise<string> {
        const { closeResponse } = this;
        // Dismissing the sheet answers its cancel button, so the close response is that button.
        const cancelButtonText = this.get_response_label(closeResponse) ?? 'Cancel';
        const chosenLabel = await action({
            title: this._responses.heading || undefined,
            message: this._responses.body || undefined,
            cancelButtonText,
            actions: this._responses.responses.filter((r) => r.id !== closeResponse).map((r) => r.label),
        });
        if (chosenLabel === cancelButtonText) return closeResponse;
        return this._responses.resolveLabel(chosenLabel);
    }
}
