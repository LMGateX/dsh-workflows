import { inspect } from 'node:util';
// rc.4 Node PTC renders inspect(seq, sender, blocks) as three space-separated
// arguments. Reproduce only that exact presentation of a successful dispatch;
// don't parse JS, search for fragments, or infer an identity from body text.
export function fieldDisplay({ seq, sender, blocks }) {
    if (!Number.isSafeInteger(seq) || typeof sender !== 'string' || !sender || /[\r\n]/.test(sender)
        || !blocks?.length || !blocks.every(b => b && typeof b === 'object' && 'type' in b && b.type === 'text'
        && 'text' in b && typeof b.text === 'string'))
        return;
    const prefix = `${seq} ${sender} `;
    const text = prefix + inspect(blocks, { depth: null, maxArrayLength: null, maxStringLength: null });
    return { prefix, text };
}
// Reject unrelated log lines before hashing. The lexical test only locates a
// candidate; the caller verifies its complete fingerprint and invocation.
export function* displayCandidates(text, fields) {
    if (!fields && !text.includes('"schemaVersion"'))
        return;
    const lines = text.split('\n');
    let next = 0;
    for (let start = 0; start < lines.length; start++) {
        const line = lines[start];
        const offset = next;
        next += line.length + 1;
        if (line.startsWith('{') && line.includes('"schemaVersion"') && line.includes('"items"')) {
            yield { start, offset, text: line, split: false };
            continue;
        }
        if (!fields || !/^\d+ .+ \[/.test(line))
            continue;
        if (line.endsWith(']'))
            yield { start, offset, text: line, split: true };
        else if (line.endsWith('[')) {
            let end = start + 1;
            while (lines[end]?.startsWith('  '))
                end++;
            if (lines[end] === ']') {
                const group = lines.slice(start, end + 1).join('\n');
                yield { start, offset, text: group, split: true };
                next = offset + group.length + 1;
                start = end;
            }
        }
    }
}
