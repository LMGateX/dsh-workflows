import { createHash } from 'node:crypto';
import { revision } from './validation.js';
export function deliveryMemberRef(instanceId, sessionId, createdAt) {
    revision(createdAt, 'delivery member creation time');
    return createHash('sha256').update(JSON.stringify([instanceId, sessionId, createdAt])).digest('hex');
}
