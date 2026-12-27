// Stylistic sets and small capitals use one-to-one GSUB substitutions.
export function isLatinVariant(tag) {
    return /^(?:ss(?:0[1-9]|1[0-9]|20)|smcp|c2sc)$/.test(tag);
}

// A lookup can be shared by several features. Its position in the font's
// LookupList, not the order of the options, determines when it runs.
export function latinLookups(query, tags) {
    const byIndex = new Map();
    for (const tag of tags) {
        if (tag !== 'liga' && !isLatinVariant(tag)) continue;
        const feature = query.getFeature({ script: 'latn', tag });
        for (const index of feature.lookupListIndexes) {
            if (!byIndex.has(index)) byIndex.set(index, tag);
        }
    }
    return Array.from(byIndex.keys()).sort((a, b) => a - b).map(index => ({
        tag: byIndex.get(index),
        lookup: query.getLookupByIndex(index)
    })).filter(entry => entry.lookup);
}

export function applyVariant(query, tokens, tag, lookup) {
    const substitutes = [];
    for (const subtable of lookup.subtables) {
        // Extension substitutions (type 7) wrap the actual lookup type.
        const table = lookup.lookupType === 7 ? subtable : lookup;
        if (table.lookupType === 1) {
            substitutes.push(query.getLookupMethod(table, subtable.extension || subtable));
        }
    }
    if (!substitutes.length) return;

    // The Latin word ranges used for ligatures exclude accented letters
    // and digits. Fonts can supply variants for these as well, e.g. zero.
    for (const token of tokens) {
        if (token.state.deleted || !/[\p{Script=Latin}\p{Script=Common}]/u.test(token.char)) continue;
        for (const substitute of substitutes) {
            const glyph = substitute(token.activeState.value);
            if (typeof glyph === 'number') {
                token.setState(tag, glyph);
                break; // Only the first matching subtable of a lookup applies.
            }
        }
    }
}
