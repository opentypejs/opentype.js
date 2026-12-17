// The `hmtx` table contains the horizontal metrics for all glyphs.
// https://www.microsoft.com/typography/OTSPEC/hmtx.htm

import parse from '../parse.mjs';
import table from '../table.mjs';

// Calls `callback(glyphIndex, advanceWidth, leftSideBearing)` for every glyph.
// The table holds `numMetrics` longHorMetric records (advanceWidth + lsb). If
// there are more glyphs than records, the advance width of the last record
// applies to the remaining glyphs, and their left side bearings follow in a
// separate array of `numGlyphs - numMetrics` int16 values.
// https://learn.microsoft.com/en-us/typography/opentype/spec/hmtx
function parseHmtxEntries(data, start, numMetrics, numGlyphs, tableLength, callback) {
    let advanceWidth;
    let leftSideBearing;
    const p = new parse.Parser(data, start);
    // Number of trailing left side bearings actually present in the table.
    // Fonts with a truncated array keep the last record's value, as before.
    let numExtraLsbs = numGlyphs - numMetrics;
    if (tableLength !== undefined) {
        numExtraLsbs = Math.min(numExtraLsbs, Math.floor((tableLength - numMetrics * 4) / 2));
    }
    for (let i = 0; i < numGlyphs; i += 1) {
        if (i < numMetrics) {
            advanceWidth = p.parseUShort();
            leftSideBearing = p.parseShort();
        } else if (i - numMetrics < numExtraLsbs) {
            leftSideBearing = p.parseShort();
        }

        callback(i, advanceWidth, leftSideBearing);
    }
}

function parseHmtxTableAll(data, start, numMetrics, numGlyphs, glyphs, tableLength) {
    parseHmtxEntries(data, start, numMetrics, numGlyphs, tableLength, function(i, advanceWidth, leftSideBearing) {
        const glyph = glyphs.get(i);
        glyph.advanceWidth = advanceWidth;
        glyph.leftSideBearing = leftSideBearing;
    });
}

function parseHmtxTableOnLowMemory(font, data, start, numMetrics, numGlyphs, tableLength) {
    font._hmtxTableData = {};
    parseHmtxEntries(data, start, numMetrics, numGlyphs, tableLength, function(i, advanceWidth, leftSideBearing) {
        font._hmtxTableData[i] = {
            advanceWidth: advanceWidth,
            leftSideBearing: leftSideBearing
        };
    });
}

// Parse the `hmtx` table, which contains the horizontal metrics for all glyphs.
// This function augments the glyph array, adding the advanceWidth and leftSideBearing to each glyph.
// `tableLength` (optional) is the table size in bytes, used to avoid reading past its end.
function parseHmtxTable(font, data, start, numMetrics, numGlyphs, glyphs, opt, tableLength) {
    if (opt.lowMemory)
        parseHmtxTableOnLowMemory(font, data, start, numMetrics, numGlyphs, tableLength);
    else
        parseHmtxTableAll(data, start, numMetrics, numGlyphs, glyphs, tableLength);
}

function makeHmtxTable(glyphs) {
    const t = new table.Table('hmtx', []);
    for (let i = 0; i < glyphs.length; i += 1) {
        const glyph = glyphs.get(i);
        const advanceWidth = glyph.advanceWidth || 0;
        const leftSideBearing = glyph.leftSideBearing || 0;
        t.fields.push({name: 'advanceWidth_' + i, type: 'USHORT', value: advanceWidth});
        t.fields.push({name: 'leftSideBearing_' + i, type: 'SHORT', value: leftSideBearing});
    }

    return t;
}

export default { parse: parseHmtxTable, make: makeHmtxTable };
