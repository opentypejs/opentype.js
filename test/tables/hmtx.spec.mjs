import assert from 'assert';
import { parse } from '../../src/opentype.mjs';
import hmtx from '../../src/tables/hmtx.mjs';
import { unhex } from '../testutil.mjs';
import { readFileSync } from 'fs';
const loadSync = (url, opt) => parse(readFileSync(url), opt);

// 2 longHorMetric records followed by 2 trailing left side bearings:
// (500, 10), (600, 20), lsb 30, lsb -40
const data = unhex('01F4 000A 0258 0014 001E FFD8');

function parseGlyphs(data, numMetrics, numGlyphs, opt, tableLength) {
    const glyphs = [];
    for (let i = 0; i < numGlyphs; i += 1) glyphs.push({});
    const glyphSet = { get: (i) => glyphs[i] };
    const font = {};
    hmtx.parse(font, data, 0, numMetrics, numGlyphs, glyphSet, opt || {}, tableLength);
    return opt && opt.lowMemory ? Object.values(font._hmtxTableData) : glyphs;
}

describe('tables/hmtx.mjs', function() {
    it('reads the left side bearings that follow the hMetrics array', function() {
        assert.deepStrictEqual(parseGlyphs(data, 2, 4, {}, 12), [
            { advanceWidth: 500, leftSideBearing: 10 },
            { advanceWidth: 600, leftSideBearing: 20 },
            { advanceWidth: 600, leftSideBearing: 30 },
            { advanceWidth: 600, leftSideBearing: -40 }
        ]);
    });

    it('reads the trailing left side bearings in low memory mode', function() {
        assert.deepStrictEqual(parseGlyphs(data, 2, 4, { lowMemory: true }, 12), [
            { advanceWidth: 500, leftSideBearing: 10 },
            { advanceWidth: 600, leftSideBearing: 20 },
            { advanceWidth: 600, leftSideBearing: 30 },
            { advanceWidth: 600, leftSideBearing: -40 }
        ]);
    });

    it('does not read past the end of a truncated table', function() {
        // only one of the two trailing left side bearings is present
        assert.deepStrictEqual(parseGlyphs(data, 2, 4, {}, 10), [
            { advanceWidth: 500, leftSideBearing: 10 },
            { advanceWidth: 600, leftSideBearing: 20 },
            { advanceWidth: 600, leftSideBearing: 30 },
            { advanceWidth: 600, leftSideBearing: 30 }
        ]);
        // no trailing array at all: keep the last record's values
        assert.deepStrictEqual(parseGlyphs(unhex('01F4 000A 0258 0014'), 2, 4, {}, 8)[3],
            { advanceWidth: 600, leftSideBearing: 20 });
    });

    it('parses the trailing left side bearings of a real font', function() {
        // numberOfHMetrics = 1111, numGlyphs = 1113 (values checked with fontTools)
        const font = loadSync('./test/fonts/SourceSansPro-Regular.otf');
        assert.equal(font.numberOfHMetrics, 1111);
        const metrics = [1110, 1111, 1112].map(i => {
            const glyph = font.glyphs.get(i);
            return [glyph.advanceWidth, glyph.leftSideBearing];
        });
        assert.deepStrictEqual(metrics, [[0, -123], [0, -124], [0, 0]]);
    });
});
