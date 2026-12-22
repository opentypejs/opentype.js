// The `kern` table contains kerning pairs.
// Note that some fonts use the GPOS OpenType layout table to specify kerning.
// https://www.microsoft.com/typography/OTSPEC/kern.htm

import check from '../check.mjs';
import parse from '../parse.mjs';

// Split the pairs of a subtable by the direction in which they move the glyphs of horizontal text:
// along the line, or up and down if the subtable is cross-stream.
// Subtables for vertical text are not supported.
function splitPairs(pairs, isHorizontal, isCrossStream) {
    return {
        horizontal: isHorizontal && !isCrossStream ? pairs : {},
        crossStream: isHorizontal && isCrossStream ? pairs : {}
    };
}

function parseWindowsKernTable(p) {
    const pairs = {};
    // Skip nTables.
    p.skip('uShort');
    const subtableVersion = p.parseUShort();
    check.argument(subtableVersion === 0, 'Unsupported kern sub-table version.');
    // Skip subtableLength.
    p.skip('uShort');
    const coverage = p.parseUShort();
    const nPairs = p.parseUShort();
    // Skip searchRange, entrySelector, rangeShift.
    p.skip('uShort', 3);
    for (let i = 0; i < nPairs; i += 1) {
        const leftIndex = p.parseUShort();
        const rightIndex = p.parseUShort();
        const value = p.parseShort();
        pairs[leftIndex + ',' + rightIndex] = value;
    }
    // Coverage bit 0 is set for horizontal text, bit 2 for cross-stream kerning.
    return splitPairs(pairs, coverage & 0x0001, coverage & 0x0004);
}

function parseMacKernTable(p) {
    const pairs = {};
    // The Mac kern table stores the version as a fixed (32 bits) but we only loaded the first 16 bits.
    // Skip the rest.
    p.skip('uShort');
    const nTables = p.parseULong();
    //check.argument(nTables === 1, 'Only 1 subtable is supported (got ' + nTables + ').');
    if (nTables > 1) {
        console.warn('Only the first kern subtable is supported.');
    }
    p.skip('uLong');
    const coverage = p.parseUShort();
    const subtableVersion = coverage & 0xFF;
    p.skip('uShort');
    if (subtableVersion === 0) {
        const nPairs = p.parseUShort();
        // Skip searchRange, entrySelector, rangeShift.
        p.skip('uShort', 3);
        for (let i = 0; i < nPairs; i += 1) {
            const leftIndex = p.parseUShort();
            const rightIndex = p.parseUShort();
            const value = p.parseShort();
            pairs[leftIndex + ',' + rightIndex] = value;
        }
    }
    // Coverage bit 0x8000 is set for vertical text, 0x4000 for cross-stream kerning
    // and 0x2000 for the kerning of a variation, which is not supported.
    return splitPairs(pairs, !(coverage & 0xA000), coverage & 0x4000);
}

// Parse the `kern` table which contains kerning pairs.
// Returns the `horizontal` and `crossStream` pairs, with 'left,right' glyph indexes as keys.
function parseKernTable(data, start) {
    const p = new parse.Parser(data, start);
    const tableVersion = p.parseUShort();
    if (tableVersion === 0) {
        return parseWindowsKernTable(p);
    } else if (tableVersion === 1) {
        return parseMacKernTable(p);
    } else {
        throw new Error('Unsupported kern table version (' + tableVersion + ').');
    }
}

export default { parse: parseKernTable };
