// <priel-refresh-view> — `Priel.RefreshView`: pull down to refresh. A touch (a mouse drag with
// `allow-mouse-drag`) pushes the child down against a rubber band; releasing past 144px sets
// `refreshing` and emits `refresh-requested`. The app sets `refreshing` FALSE when it is done.
// A refresh the app starts while the content is scrolled floats a spinner over it instead, so
// no row moves.
//
// Children: the last element appended is the child, as `set_child` leaves it. Its height is the
// view's less the open gap.
//
// NOT PORTED: the pull by touchpad overscroll, which a `wheel` event cannot tell from momentum.
//
// Reference: Priel `src/priel-refresh-view.c` and `docs/design/refresh-view.md`.

import { PRIEL_REFRESH, prielRefreshSlope, prielRefreshSpring, prielRefreshTravel } from '@gjsify/adwaita-core';

import type { DispatchedSignals } from '../signals.js';
import { WidgetElement } from '../widget-element.js';
import './adw-spinner.js';
import './gtk-image.js';

const CHROME_CLASS = 'priel-refresh-chrome';

interface Drag {
    readonly x: number;
    readonly y: number;
    claimed: boolean;
    pull: number;
    /** The finger's velocity in px/s, downward positive. */
    velocity: number;
    time: number;
}

export class PrielRefreshView extends WidgetElement {
    static readonly signals: DispatchedSignals = {
        'refresh-requested': 'refresh-requested',
        'notify::child': 'notify::child',
        'notify::refreshing': 'notify::refreshing',
        'notify::enabled': 'notify::enabled',
        'notify::allow-mouse-drag': 'notify::allow-mouse-drag',
    };

    static get observedAttributes() {
        return ['refreshing', 'enabled', 'allow-mouse-drag'];
    }

    private _refreshing = false;
    private _gap = 0;
    private _frame = 0;
    private _drag: Drag | null = null;
    private _swallowClick = false;
    private _indicator!: HTMLDivElement;
    private _cue!: HTMLDivElement;
    private _floating!: HTMLDivElement;
    private _status!: HTMLSpanElement;
    private _chrome: HTMLDivElement | null = null;

    get child(): Element | null {
        const children = [...this.children].filter((c) => !c.classList.contains(CHROME_CLASS));
        return children.at(-1) ?? null;
    }

    set child(value: Element | null) {
        const previous = this.child;
        if (value === previous) return;
        previous?.removeAttribute('aria-busy');
        previous?.remove();
        if (value !== null) this.prepend(value);
        this._syncBusy();
        this._emit('notify::child', { child: value });
    }

    get_child(): Element | null {
        return this.child;
    }

    set_child(child: Element | null): void {
        this.child = child;
    }

    get refreshing(): boolean {
        return this._refreshing;
    }

    set refreshing(value: boolean) {
        const next = !!value;
        if (next === this._refreshing) return;
        this._drag = null;
        this._setRefreshing(next);
        if (next) this._startByApp();
        else this._stop();
    }

    get_refreshing(): boolean {
        return this.refreshing;
    }

    set_refreshing(refreshing: boolean): void {
        this.refreshing = refreshing;
    }

    /** `PrielRefreshView:enabled`, TRUE by default. */
    get enabled(): boolean {
        return this.getAttribute('enabled') !== 'false';
    }

    set enabled(value: boolean) {
        if (!!value === this.enabled) return;
        this.setAttribute('enabled', String(!!value));
    }

    get_enabled(): boolean {
        return this.enabled;
    }

    set_enabled(enabled: boolean): void {
        this.enabled = enabled;
    }

    get allow_mouse_drag(): boolean {
        return this.hasAttribute('allow-mouse-drag');
    }

    set allow_mouse_drag(value: boolean) {
        this.toggleAttribute('allow-mouse-drag', !!value);
    }

    get allowMouseDrag(): boolean {
        return this.allow_mouse_drag;
    }

    set allowMouseDrag(value: boolean) {
        this.allow_mouse_drag = value;
    }

    get_allow_mouse_drag(): boolean {
        return this.allow_mouse_drag;
    }

    set_allow_mouse_drag(allow: boolean): void {
        this.allow_mouse_drag = allow;
    }

    connectedCallback() {
        if (this._chrome !== null) return;
        this._build();
        this.addEventListener('touchstart', (e) => this._onTouchStart(e), { passive: true });
        this.addEventListener('touchmove', (e) => this._onTouchMove(e), { passive: false });
        this.addEventListener('touchend', () => this._release());
        this.addEventListener('touchcancel', () => this._cancel());
        this.addEventListener('pointerdown', (e) => this._onPointerDown(e));
        this.addEventListener('pointermove', (e) => this._onPointerMove(e));
        this.addEventListener('pointerup', (e) => e.pointerType === 'mouse' && this._release());
        this.addEventListener('pointercancel', (e) => e.pointerType === 'mouse' && this._cancel());
        this.addEventListener('click', (e) => this._onClick(e), true);
        // `refreshing` may be in the markup.
        if (this.hasAttribute('refreshing')) this.refreshing = true;
    }

    disconnectedCallback() {
        this._cancel();
        this._jump(this._refreshing && this._gap > 0 ? PRIEL_REFRESH.gapPx : 0);
    }

    attributeChangedCallback(name: string, previous: string | null, value: string | null) {
        if (previous === value) return;
        if (name === 'refreshing') {
            if (this._chrome !== null) this.refreshing = value !== null;
            return;
        }
        if (name === 'enabled' && !this.enabled) this._cancel();
        this._emit(`notify::${name}`, {});
    }

    private _build(): void {
        const chrome = document.createElement('div');
        chrome.className = CHROME_CLASS;
        const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, ...children: Node[]) => {
            const element = document.createElement(tag);
            element.className = className;
            element.append(...children);
            return element;
        };
        const spinner = () => {
            const element = document.createElement('adw-spinner');
            element.setAttribute('size', '24');
            element.setAttribute('aria-label', 'Refreshing');
            return element;
        };
        const icon = document.createElement('gtk-image');
        icon.setAttribute('icon-name', 'view-refresh-symbolic');
        icon.setAttribute('aria-hidden', 'true');
        this._cue = make('div', 'cue', icon);
        this._indicator = make('div', 'priel-refresh-indicator', this._cue, spinner());
        this._floating = make('div', 'priel-refresh-floating', make('div', 'osd', spinner()));
        this._status = make('span', 'priel-refresh-status');
        this._status.setAttribute('aria-live', 'polite');
        chrome.append(make('div', 'priel-refresh-gap', this._indicator), this._floating, this._status);
        this.appendChild(chrome);
        this._chrome = chrome;
        this.setAttribute('role', 'group');
        this._render();
    }

    private _emit(event: string, detail: object): void {
        this.dispatchEvent(new CustomEvent(event, { detail }));
    }

    private _syncBusy(): void {
        if (this._refreshing) this.child?.setAttribute('aria-busy', 'true');
        else this.child?.removeAttribute('aria-busy');
    }

    private _setRefreshing(value: boolean): void {
        this._refreshing = value;
        this._syncBusy();
        if (this._status !== undefined) this._status.textContent = value ? 'Refreshing' : '';
        this._emit('notify::refreshing', { refreshing: value });
    }

    private get _scrolled(): boolean {
        const child = this.child;
        if (child === null) return false;
        return [child, ...child.querySelectorAll('*')].some((el) => el.scrollTop > 0);
    }

    private _startByApp(): void {
        if (this._chrome === null) return;
        if (this._gap === 0 && this._scrolled) {
            this._floating.classList.add('revealed');
            return;
        }
        this._moveByApp(PRIEL_REFRESH.gapPx);
    }

    private _stop(): void {
        if (this._chrome === null) return;
        if (this._floating.classList.contains('revealed')) {
            this._floating.classList.remove('revealed');
            return;
        }
        // An opening still running finishes first; its end closes the gap.
        if (this._frame === 0) this._moveByApp(0);
    }

    /** A move no finger drives: it jumps under reduced motion. */
    private _moveByApp(to: number): void {
        if (matchMedia('(prefers-reduced-motion: reduce)').matches || !this.isConnected) this._jump(to);
        else this._spring(to, 0);
    }

    private _jump(to: number): void {
        cancelAnimationFrame(this._frame);
        this._frame = 0;
        this._gap = to;
        this._render();
    }

    private _spring(to: number, velocity: number): void {
        cancelAnimationFrame(this._frame);
        const from = this._gap;
        const start = performance.now();
        const step = () => {
            const value = prielRefreshSpring(from, to, velocity, (performance.now() - start) / 1000);
            if (Math.abs(value - to) < 0.5) {
                this._frame = 0;
                this._gap = to;
                this._render();
                if (!this._refreshing && to > 0) this._moveByApp(0);
                return;
            }
            this._gap = value;
            this._render();
            this._frame = requestAnimationFrame(step);
        };
        this._frame = requestAnimationFrame(step);
    }

    private _render(): void {
        if (this._chrome === null) return;
        const gap = Math.max(0, this._gap);
        this.style.setProperty('--priel-gap', `${gap}px`);
        // The pull that would hold this gap, so a spring back fades as the pull did.
        const height = this.clientHeight;
        const pull = this._drag?.claimed
            ? this._drag.pull
            : height > gap
              ? (gap * height) / (PRIEL_REFRESH.stretch * (height - gap))
              : 0;
        const spinning = this._refreshing;
        this._indicator.classList.toggle('spinning', spinning);
        this._indicator.style.opacity = String(spinning ? 1 : Math.min(1, pull / PRIEL_REFRESH.armPx));
        this._cue.classList.toggle('armed', !spinning && this._drag?.claimed === true && pull >= PRIEL_REFRESH.armPx);
    }

    /** A pull may start: idle, at rest, and every scroller under the finger at its top. */
    private _begin(target: EventTarget | null, x: number, y: number): void {
        this._drag = null;
        if (!this.enabled || this._refreshing || this._gap > 0) return;
        if (this._floating.classList.contains('revealed')) return;
        for (let at = target as Element | null; at !== null && at !== this; at = at.parentElement)
            if (at.scrollTop > 0) return;
        this._drag = { x, y, claimed: false, pull: 0, velocity: 0, time: performance.now() };
    }

    /** TRUE while the gesture belongs to the pull, so the browser must not scroll with it. */
    private _move(x: number, y: number): boolean {
        const drag = this._drag;
        if (drag === null) return false;
        const dx = x - drag.x;
        const dy = y - drag.y;
        if (!drag.claimed) {
            const downward = dy > 0 && dy >= Math.abs(dx);
            if (Math.hypot(dx, dy) <= PRIEL_REFRESH.dragThresholdPx) return downward;
            if (!downward) {
                this._drag = null;
                return false;
            }
            drag.claimed = true;
        }
        const now = performance.now();
        const pull = Math.max(0, dy);
        if (now > drag.time) drag.velocity = ((pull - drag.pull) / (now - drag.time)) * 1000;
        drag.time = now;
        drag.pull = pull;
        this._jump(prielRefreshTravel(pull, this.clientHeight));
        return true;
    }

    private _release(): void {
        const drag = this._drag;
        this._drag = null;
        if (drag === null || !drag.claimed) return;
        const velocity = drag.velocity * prielRefreshSlope(drag.pull, this.clientHeight);
        if (drag.pull < PRIEL_REFRESH.armPx) {
            this._spring(0, velocity);
            return;
        }
        this._setRefreshing(true);
        this._emit('refresh-requested', {});
        this._spring(PRIEL_REFRESH.gapPx, velocity);
    }

    private _cancel(): void {
        const claimed = this._drag?.claimed === true;
        this._drag = null;
        if (claimed) this._moveByApp(0);
    }

    private _onTouchStart(event: TouchEvent): void {
        if (event.touches.length !== 1) return this._cancel();
        const touch = event.touches[0]!;
        this._begin(event.target, touch.clientX, touch.clientY);
    }

    private _onTouchMove(event: TouchEvent): void {
        const touch = event.touches[0]!;
        if (this._move(touch.clientX, touch.clientY) && event.cancelable) event.preventDefault();
    }

    private _onPointerDown(event: PointerEvent): void {
        this._swallowClick = false;
        if (event.pointerType !== 'mouse' || event.button !== 0 || !this.allow_mouse_drag) return;
        this._begin(event.target, event.clientX, event.clientY);
    }

    private _onPointerMove(event: PointerEvent): void {
        if (event.pointerType !== 'mouse' || this._drag === null) return;
        if (!this._move(event.clientX, event.clientY) || !this._drag?.claimed) return;
        this._swallowClick = true;
        // THROWS `NotFoundError` for a pointer the platform no longer tracks; the drag then
        // goes on over the view's own events.
        try {
            this.setPointerCapture(event.pointerId);
        } catch {
            // no capture
        }
        event.preventDefault();
    }

    private _onClick(event: Event): void {
        if (!this._swallowClick) return;
        this._swallowClick = false;
        event.preventDefault();
        event.stopPropagation();
    }
}

customElements.define('priel-refresh-view', PrielRefreshView);
