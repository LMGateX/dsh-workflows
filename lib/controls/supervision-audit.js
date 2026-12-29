import { array, boolean, freeze, id, invalid, record, revision } from './validation.js';
// Retained evidence only. No live supervision or activity collection.
export const SUPERVISION_TRIGGERS = ['scheduled', 'suspicion'];
export const SUPERVISION_VERDICTS = ['on-track', 'suspicion', 'uncertain'];
export const SUPERVISION_SEVERITIES = ['info', 'concern', 'alert'];
const MAX_EPISODES = 2000;
function integer(value, where, minimum, maximum) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum || value > maximum)
        invalid(where + ' must be an integer between ' + minimum + ' and ' + maximum);
    return value;
}
function text(value, where, maximum = 2048) {
    if (typeof value !== 'string' || value.length > maximum || value.includes('\u0000'))
        invalid(where + ' must be bounded text');
    return value;
}
function parseEvidence(value) {
    const raw = record(value, 'supervision evidence', ['events', 'productWrites', 'supportWrites', 'productFiles', 'supportFiles', 'noProductHours', 'rootsConfigured']);
    const files = (key) => {
        const rows = array(raw[key], 'supervision ' + key).map((row, index) => text(row, 'supervision ' + key + '[' + index + ']', 512));
        if (rows.length > 100 || new Set(rows).size !== rows.length)
            invalid('supervision ' + key + ' must be bounded unique paths');
        return freeze(rows);
    };
    return freeze({
        events: integer(raw.events, 'supervision events', 0, 1_000_000),
        productWrites: integer(raw.productWrites, 'supervision productWrites', 0, 1_000_000),
        supportWrites: integer(raw.supportWrites, 'supervision supportWrites', 0, 1_000_000),
        productFiles: files('productFiles'), supportFiles: files('supportFiles'),
        noProductHours: raw.noProductHours === null ? null : (() => { const n = raw.noProductHours; if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 100000)
            invalid('supervision noProductHours must be null or a non-negative number'); return n; })(),
        rootsConfigured: boolean(raw.rootsConfigured, 'supervision rootsConfigured'),
    });
}
function parseEpisode(value) {
    const raw = record(value, 'supervision episode', ['episodeId', 'ownerSessionId', 'ticketId', 'research', 'at', 'trigger', 'verdict', 'severity', 'observed', 'possibleIssue', 'confidence', 'delivery', 'evidence']);
    if (!SUPERVISION_TRIGGERS.includes(raw.trigger))
        invalid('supervision trigger is invalid');
    if (!SUPERVISION_VERDICTS.includes(raw.verdict))
        invalid('supervision verdict is invalid');
    if (!SUPERVISION_SEVERITIES.includes(raw.severity))
        invalid('supervision severity is invalid');
    if (!['none', 'card', 'card+agent'].includes(raw.delivery))
        invalid('supervision delivery is invalid');
    return freeze({
        episodeId: id(raw.episodeId, 'supervision episodeId'), ownerSessionId: id(raw.ownerSessionId, 'supervision ownerSessionId'),
        ticketId: raw.ticketId === undefined || raw.ticketId === null ? null : id(raw.ticketId, 'supervision ticketId'),
        research: raw.research === undefined ? false : boolean(raw.research, 'supervision research'), at: revision(raw.at, 'supervision at'),
        trigger: raw.trigger, verdict: raw.verdict, severity: raw.severity,
        observed: text(raw.observed, 'supervision observed', 4096), possibleIssue: text(raw.possibleIssue, 'supervision possibleIssue', 2048),
        confidence: (() => { const n = raw.confidence; if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 1)
            invalid('supervision confidence must be 0..1'); return n; })(),
        delivery: raw.delivery, evidence: parseEvidence(raw.evidence),
    });
}
export function parseSupervisionDocument(value) {
    const raw = record(value, 'supervision document', ['schemaVersion', 'revision', 'ownerSessionId', 'workspaceId', 'createdAt', 'lastScheduledAt', 'lastSuspicionAt', 'consecutiveOnTrack', 'backoffUntil', 'hourKey', 'hourCalls', 'dailyKey', 'dailyCalls', 'dailyTokens', 'episodes']);
    if (raw.schemaVersion !== 1)
        invalid('unsupported supervision schemaVersion');
    const episodes = array(raw.episodes, 'supervision episodes').map(parseEpisode);
    if (episodes.length > MAX_EPISODES)
        invalid('supervision episode budget exceeded');
    return freeze({
        schemaVersion: 1, revision: revision(raw.revision, 'supervision revision'), ownerSessionId: id(raw.ownerSessionId, 'ownerSessionId'),
        workspaceId: id(raw.workspaceId, 'workspaceId'), createdAt: revision(raw.createdAt, 'supervision createdAt'),
        lastScheduledAt: revision(raw.lastScheduledAt, 'supervision lastScheduledAt'),
        lastSuspicionAt: raw.lastSuspicionAt === null ? null : revision(raw.lastSuspicionAt, 'supervision lastSuspicionAt'),
        consecutiveOnTrack: integer(raw.consecutiveOnTrack, 'supervision consecutiveOnTrack', 0, 100000),
        backoffUntil: raw.backoffUntil === null ? null : revision(raw.backoffUntil, 'supervision backoffUntil'),
        hourKey: text(raw.hourKey, 'supervision hourKey', 13), hourCalls: integer(raw.hourCalls, 'supervision hourCalls', 0, 100000),
        dailyKey: text(raw.dailyKey, 'supervision dailyKey', 10), dailyCalls: integer(raw.dailyCalls, 'supervision dailyCalls', 0, 100000),
        dailyTokens: integer(raw.dailyTokens, 'supervision dailyTokens', 0, 100_000_000),
        episodes: freeze(episodes),
    });
}
