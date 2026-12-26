// ADR 0087: a flagged namespace nothing answers is `undefined`, and a flagged one the
// renderer answers is still the renderer's. Without `--gi-renderer` nothing answers either.
import Adw from 'gi://Adw?version=1&optional';
import Priel from 'gi://Priel?version=0&optional';

export const kind = typeof Priel;
export const exercise = () => ({ absent: Priel === undefined, adw: typeof Adw?.ActionRow });
