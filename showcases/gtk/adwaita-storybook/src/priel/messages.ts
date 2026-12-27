// The inbox both Priel stories show, in every renderer.

export interface Message {
    readonly sender: string;
    readonly text: string;
}

export const MESSAGES: readonly Message[] = [
    { sender: 'Ada Lovelace', text: 'The notes on the engine are ready for you.' },
    { sender: 'Grace Hopper', text: 'Found the moth. It was in relay 70.' },
    { sender: 'Alan Turing', text: 'Lunch at one? I have a question about tapes.' },
    { sender: 'Katherine Johnson', text: 'Trajectory checked twice, it holds.' },
    { sender: 'Edsger Dijkstra', text: 'I wrote it down by hand. Attached.' },
    { sender: 'Barbara Liskov', text: 'Can a square stand in for a rectangle? No.' },
];

/** What a refresh brings in, one per refresh. */
export const NEW_MESSAGES: readonly Message[] = [
    { sender: 'Margaret Hamilton', text: 'The landing software passed every run.' },
    { sender: 'Linus Torvalds', text: 'Merged. Please rebase the rest.' },
    { sender: 'Radia Perlman', text: 'The tree converged. No more loops.' },
];
