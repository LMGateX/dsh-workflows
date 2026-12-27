import { editOwner, ownerToken } from './cache.js';
import { publicationIdentity } from './loader.js';
import { eligibleSources } from './protection.js';
import { AUTHORING, selection } from './settings.js';
// Only WorkflowManager assigns this origin, to its own immutable candidate.
export const authoringOrigin = ownerToken(AUTHORING);
// A source id can be re-bound; recovery follows only the original publication
// key, still eligible under BOTH the session and the workspace selection.
function publications(library, current, pinned, root) {
    const eligible = new Set(eligibleSources(current, pinned, library));
    const keys = new Map();
    for (const source of selection({ library, binding: current }, current)) {
        if (source !== 'matt' && eligible.has(source.id))
            keys.set(source.id, publicationIdentity(source, root).key);
    }
    return keys;
}
/** Declaration hints only. No stored message, other Agent or child can restore
 * a Skill read. The existing guard is the sole durable recovery authority. */
export class EditScope {
    agent;
    workspace;
    root;
    author;
    current;
    loaded;
    owner;
    // null permits just the final status check after our own finish/cancel.
    held = new Map();
    constructor(agent, workspace, root, author, current) {
        this.agent = agent;
        this.workspace = workspace;
        this.root = root;
        this.author = author;
        this.current = current;
        this.owner = ownerToken(editOwner(workspace, agent.id));
    }
    get full() { return this.author || this.loaded !== undefined; }
    get visible() { return this.full || this.held.size !== 0; }
    canOffer(lastProviderChange) {
        return this.author || this.held.size !== 0 || (this.loaded !== undefined && this.loaded >= lastProviderChange);
    }
    // One cold check per live owner, never per ordinary model step. No discovery,
    // working-tree read, Skill load or new pin just to decide tool visibility.
    async restore(host) {
        const pin = await host.session(this.agent.id, this.workspace);
        if (!pin)
            return;
        const { library, binding } = await host.read(this.workspace);
        const keys = new Set(publications(library, binding ?? library.fallback, pin, this.root).values());
        for (const key of keys) {
            const guard = await host.guard(key);
            if (guard.edit?.owner === this.owner)
                this.held.set(key, guard.edit.id);
        }
    }
    bindingsChanged(doc) {
        if (this.author || !this.visible)
            return;
        const pin = doc.sessions[this.agent.id];
        if (!doc.authoring?.[this.workspace] || pin?.workspaceId !== this.workspace)
            this.loaded = undefined;
        if (!this.held.size)
            return;
        try {
            if (pin?.workspaceId !== this.workspace)
                return this.held.clear();
            const current = doc.workspaces[this.workspace] ?? doc.library.fallback;
            const keys = new Set(publications(doc.library, current, pin.binding, this.root).values());
            for (const key of this.held.keys())
                if (!keys.has(key))
                    this.held.delete(key);
        }
        catch {
            this.held.clear();
        }
    }
    publicationChanged(guard, actor) {
        if (this.author)
            return;
        if (guard.edit?.owner === this.owner)
            this.held.set(guard.key, guard.edit.id);
        else if (!guard.edit && actor === this.agent && this.held.has(guard.key))
            this.held.set(guard.key, null);
        else
            this.held.delete(guard.key);
    }
    async recovery(host, status) {
        const targets = new Map();
        const pin = await host.session(this.agent.id, this.workspace);
        if (!pin)
            return targets;
        const { library, binding } = await host.read(this.workspace);
        for (const [id, key] of publications(library, binding ?? library.fallback, pin, this.root)) {
            if (!this.held.has(key))
                continue;
            const { edit } = await host.guard(key);
            const prior = this.held.get(key);
            if (edit ? edit.owner === this.owner && edit.id === prior : status && prior === null)
                targets.set(id, key);
        }
        return targets;
    }
    verified(library, current, pinned, id) {
        if (!this.held.size)
            return;
        const key = publications(library, current, pinned, this.root).get(id);
        if (key && this.held.get(key) === null)
            this.held.delete(key);
    }
}
