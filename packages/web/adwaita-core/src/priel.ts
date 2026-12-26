// The numbers of the two Priel widgets the web renderer re-creates, `Priel.ContextBin` and
// `Priel.RefreshView`. Source of truth: Priel's `docs/design/{context-bin,refresh-view}.md`.

export const PRIEL_REFRESH = {
    /** Finger travel that arms a refresh on release. */
    armPx: 144,
    /** Gap held while refreshing: 12px + the 24px spinner + 12px. */
    gapPx: 48,
    /** The rubber band's coefficient. */
    stretch: 0.55,
    /** `gtk-dnd-drag-threshold`: the travel before the pull claims the sequence. */
    dragThresholdPx: 8,
    springDampingRatio: 1,
    springMass: 1,
    springStiffness: 1000,
    /** How long the floating indicator and the cue ↔ spinner crossfade take. */
    crossfadeMs: 200,
    floatingFadeMs: 250,
} as const;

export const PRIEL_CONTEXT = {
    /** `gtk-long-press-time`. */
    longPressMs: 500,
    /** `gtk-dnd-drag-threshold`: movement past it cancels a long press. */
    dragThresholdPx: 8,
} as const;

/** Where the child's top sits after the finger travelled `pull` px down a view `height` px tall. */
export function prielRefreshTravel(pull: number, height: number): number {
    const { stretch } = PRIEL_REFRESH;
    if (pull <= 0 || height <= 0) return 0;
    return (stretch * pull * height) / (height + stretch * pull);
}

/** d(travel)/d(pull): what turns the finger's release velocity into the gap's. */
export function prielRefreshSlope(pull: number, height: number): number {
    const { stretch } = PRIEL_REFRESH;
    if (height <= 0) return 0;
    const span = height + stretch * Math.max(0, pull);
    return (stretch * height * height) / (span * span);
}

/** The critically damped spring the gap settles with, `seconds` after release; clamped at `to`. */
export function prielRefreshSpring(from: number, to: number, velocity: number, seconds: number): number {
    const omega = Math.sqrt(PRIEL_REFRESH.springStiffness / PRIEL_REFRESH.springMass);
    const offset = from - to;
    const value = to + (offset + (velocity + omega * offset) * seconds) * Math.exp(-omega * seconds);
    if (offset > 0) return Math.max(to, value);
    if (offset < 0) return Math.min(to, value);
    return to;
}
