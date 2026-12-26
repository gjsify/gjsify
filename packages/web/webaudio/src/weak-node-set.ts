// The nodes that lead INTO an AudioNode.
//
// An edge of the graph must not keep a sound: a source that has ended, or was never started,
// goes away in a browser although it is still connected. A sounding one is kept by its player
// (`gst-teardown.ts`), not by the node it plays into.

import type { AudioNode } from './audio-node.js';

const refs = new WeakMap<AudioNode, WeakRef<AudioNode>>();

/** One ref per node, so that a set of refs can tell whether it holds the node. */
function refOf(node: AudioNode): WeakRef<AudioNode> {
    let ref = refs.get(node);
    if (!ref) {
        ref = new WeakRef(node);
        refs.set(node, ref);
    }
    return ref;
}

export class WeakNodeSet implements Iterable<AudioNode> {
    private readonly _refs = new Set<WeakRef<AudioNode>>();
    private readonly _collected = new FinalizationRegistry<WeakRef<AudioNode>>((ref) => this._refs.delete(ref));

    add(node: AudioNode): void {
        const ref = refOf(node);
        if (this._refs.has(ref)) return;
        this._refs.add(ref);
        this._collected.register(node, ref, ref);
    }

    delete(node: AudioNode): void {
        const ref = refOf(node);
        if (this._refs.delete(ref)) this._collected.unregister(ref);
    }

    has(node: AudioNode): boolean {
        return this._refs.has(refOf(node));
    }

    *[Symbol.iterator](): Iterator<AudioNode> {
        for (const ref of this._refs) {
            const node = ref.deref();
            if (node) yield node;
        }
    }
}
