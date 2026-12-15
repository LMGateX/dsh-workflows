// Shared between the browser and host. Compare numeric fields without rounding.
const number = /^(0|[1-9][0-9]*)$/;
const numeric = /^[0-9]+$/;
export function isVersion(value) {
    if (typeof value !== 'string' || value.length > 128 || !value.startsWith('v'))
        return false;
    const [core, pre] = parts(value);
    return core.length === 3 && core.every(part => number.test(part)) &&
        pre.every(part => /^[0-9A-Za-z-]+$/.test(part) && (!numeric.test(part) || number.test(part)));
}
function parts(value) {
    const dash = value.indexOf('-');
    return dash < 0 ? [value.slice(1).split('.'), []] : [value.slice(1, dash).split('.'), value.slice(dash + 1).split('.')];
}
function comparePart(a, b) {
    const x = numeric.test(a), y = numeric.test(b);
    if (x !== y)
        return x ? -1 : 1;
    if (x && a.length !== b.length)
        return a.length - b.length;
    return a === b ? 0 : a < b ? -1 : 1;
}
/** Ascending precedence for validated release directory names. */
export function compareVersions(a, b) {
    const [ac, ap] = parts(a), [bc, bp] = parts(b);
    for (let i = 0; i < 3; i++) {
        const diff = comparePart(ac[i], bc[i]);
        if (diff)
            return diff;
    }
    if (!ap.length || !bp.length)
        return Number(!ap.length) - Number(!bp.length);
    for (let i = 0; i < Math.min(ap.length, bp.length); i++) {
        const diff = comparePart(ap[i], bp[i]);
        if (diff)
            return diff;
    }
    return ap.length - bp.length;
}
