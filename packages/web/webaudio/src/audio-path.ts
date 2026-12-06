// The route from a source node to the destination, shared by every source node
// that scales its player by the gains along that route.

import type { AudioNode } from './audio-node.js';
import { GainNode } from './gain-node.js';
import { AudioDestinationNode } from './audio-destination-node.js';

export interface PathGains {
    /** Every GainNode on the path, source side first. */
    gains: GainNode[];
    /** False when no connection chain ends at an AudioDestinationNode. */
    reachesDestination: boolean;
}

/** Gains on the path to the destination (first path found; else the first-output chain). */
export function pathGains(source: AudioNode): PathGains {
    const visit = (node: AudioNode, seen: Set<AudioNode>): AudioNode[] | null => {
        if (node instanceof AudioDestinationNode) return [];
        if (seen.has(node)) return null;
        seen.add(node);
        for (const next of node._outputs) {
            const rest = visit(next, seen);
            if (rest) return [node, ...rest];
        }
        return null;
    };
    const seen = new Set<AudioNode>([source]);
    let path: AudioNode[] | null = null;
    for (const next of source._outputs) {
        const rest = visit(next, seen);
        if (rest) {
            path = rest;
            break;
        }
    }
    const reachesDestination = path !== null;
    if (!path) {
        path = [];
        let node: AudioNode | undefined = source._outputs.values().next().value;
        while (node && !path.includes(node)) {
            path.push(node);
            node = node._outputs.values().next().value;
        }
    }
    return { gains: path.filter((n): n is GainNode => n instanceof GainNode), reachesDestination };
}
