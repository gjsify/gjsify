// Window members on iOS. Unverified on a device; the calls are the documented ones.
//   close  — REFUSED: iOS has no public API for an app to close its own screen, and calling
//            `exit()` is both an App Store rejection and not a close.
//   back   — none: iOS has no back button, so there is nothing to watch.
//   size   — `sizeThatFits` with an unbounded side where the caller gave none.
//   focus  — the first responder: `isFirstResponder` / `becomeFirstResponder()` /
//            `resignFirstResponder()` on the view's native peer.

import type { View } from '@nativescript/core';

import type { BackPressedEvent, MeasureRoom } from './window-source.js';

interface IosViewLike {
    isFirstResponder?: boolean;
    becomeFirstResponder?(): boolean;
    resignFirstResponder?(): boolean;
    sizeThatFits?(size: { width: number; height: number }): { width: number; height: number };
}

// A function, not a constant: see `window-source.ts`.
export function canFinishWindow(): boolean {
    return false;
}

export function finishWindow(): void {
    throw new Error('iOS has no public API for an app to close its own window');
}

const peer = (view: View): IosViewLike | undefined => view.nativeViewProtected as IosViewLike | undefined;

export function isViewFocused(view: View): boolean {
    return peer(view)?.isFirstResponder === true;
}

export function focusView(view: View): void {
    peer(view)?.becomeFirstResponder?.();
}

export function blurView(view: View): void {
    peer(view)?.resignFirstResponder?.();
}

export function watchBackButton(_onBack: (event: BackPressedEvent) => void): () => void {
    return () => {};
}

export function naturalSizeOf(view: View, room: MeasureRoom): { width: number; height: number } {
    const side = (size: number) => (size < 0 ? Number.MAX_VALUE : size);
    const size = peer(view)?.sizeThatFits?.({ width: side(room.width), height: side(room.height) });
    return { width: size?.width ?? 0, height: size?.height ?? 0 };
}
