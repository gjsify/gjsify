// The nick lists of a label's wrap modes, apart from the label: `gtk-enums.ts` reads them in suites
// that load no `@nativescript/core`.

/** `Gtk.NaturalWrapMode`'s nicks, in the enum's order. */
export const LABEL_NATURAL_WRAP_MODES = ['inherit', 'none', 'word'] as const;

export type LabelNaturalWrapMode = (typeof LABEL_NATURAL_WRAP_MODES)[number];

/** `Pango.WrapMode`'s nicks, in the enum's order. */
export const PANGO_WRAP_MODES = ['word', 'char', 'word-char', 'none'] as const;
