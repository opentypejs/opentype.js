import assert from 'assert';
import { readFileSync } from 'fs';
import { Font, Glyph, Path, parse } from '../../src/opentype.mjs';
import { assembleFont, i16, u16, u32 } from '../font-generation-helpers.mjs';

// Build a kern table with format 0 subtables, each given as [coverage, pairs].
// Version 0 is the OpenType table, version 1 is the Apple one.
function makeKern(version, ...subtables) {
    const bytes = version === 0 ?
        [...u16(0), ...u16(subtables.length)] :
        [...u32(0x00010000), ...u32(subtables.length)];
    for (const [coverage, pairs] of subtables) {
        const body = [
            ...u16(pairs.length), ...u16(0), ...u16(0), ...u16(0), // nPairs, searchRange, entrySelector, rangeShift
            ...pairs.flatMap(([left, right, value]) => [...u16(left), ...u16(right), ...i16(value)])
        ];
        if (version === 0) {
            bytes.push(...u16(0), ...u16(6 + body.length), ...u16(coverage), ...body);
        } else {
            bytes.push(...u32(8 + body.length), ...u16(coverage), ...u16(0), ...body);
        }
    }
    return bytes;
}

// Build a font with the glyphs a, b, c and d (1 to 4) and the given kern table.
// All of them are 500 units wide and have a triangle from the baseline to y = 100.
function makeFont(kernTable) {
    const path = new Path();
    path.moveTo(0, 0);
    path.lineTo(100, 0);
    path.lineTo(100, 100);
    path.close();
    const glyphs = [...'\0abcd'].map(char =>
        new Glyph({ name: char === '\0' ? '.notdef' : char, unicode: char.charCodeAt(0), advanceWidth: 500, path }));
    const buffer = new Font({
        familyName: 'Kern', styleName: 'Regular', unitsPerEm: 1000, ascender: 800, descender: -200, glyphs
    }).toArrayBuffer();

    // opentype.js doesn't write kern tables, so add it to the tables of the generated font.
    const tables = { kern: kernTable };
    const view = new DataView(buffer);
    for (let i = 0; i < view.getUint16(4); i++) {
        const record = 12 + i * 16;
        const tag = String.fromCharCode(...new Uint8Array(buffer, record, 4));
        tables[tag] = [...new Uint8Array(buffer, view.getUint32(record + 8), view.getUint32(record + 12))];
    }
    return parse(assembleFont(tables, { sfVersion: 'OTTO' }).buffer);
}

function getPositions(font, text, { y = 0, fontSize = 1000, ...options } = {}) {
    const positions = [];
    font.forEachGlyph(text, 0, y, fontSize, options, (glyph, gX, gY) => positions.push([gX, gY]));
    return positions;
}

describe('tables/kern.mjs', function () {
    const pairs = [[1, 2, 100], [2, 3, -50]];
    const crossStreamPairs = [[1, 2, 100], [2, 3, -32768]];
    const unkerned = [[0, 0], [500, 0], [1000, 0], [1500, 0]];

    // The coverage flags of the two versions.
    const versions = [
        { version: 0, horizontal: 0x0001, vertical: 0x0000, crossStream: 0x0005, verticalCrossStream: 0x0004 },
        { version: 1, horizontal: 0x0000, vertical: 0x8000, crossStream: 0x4000, verticalCrossStream: 0xC000 }
    ];

    for (const { version, horizontal, vertical, crossStream, verticalCrossStream } of versions) {
        describe(`version ${version}`, function() {
            it('applies horizontal kerning along the line', function() {
                const font = makeFont(makeKern(version, [horizontal, pairs]));
                assert.deepEqual(font.kerningPairs, { '1,2': 100, '2,3': -50 });
                assert.equal(font.getKerningValue(1, 2), 100);
                assert.deepEqual(getPositions(font, 'abcd'), [[0, 0], [600, 0], [1050, 0], [1550, 0]]);
                assert.equal(font.getAdvanceWidth('abcd', 1000), 2050);
            });

            it('applies cross-stream kerning perpendicular to the line', function() {
                const font = makeFont(makeKern(version, [crossStream, crossStreamPairs]));
                assert.deepEqual(font.kerningPairs, {});
                assert.equal(font.getKerningValue(1, 2), 0);
                // The first pair raises b, the 0x8000 of the second one takes c back to the baseline.
                assert.deepEqual(getPositions(font, 'abcd'), [[0, 0], [500, -100], [1000, 0], [1500, 0]]);
                assert.equal(font.getAdvanceWidth('abcd', 1000), 2000);
            });

            it('ignores kerning for vertical text', function() {
                for (const coverage of [vertical, verticalCrossStream]) {
                    const font = makeFont(makeKern(version, [coverage, pairs]));
                    assert.deepEqual(font.kerningPairs, {});
                    assert.deepEqual(getPositions(font, 'abcd'), unkerned);
                }
            });

            it('keeps the horizontal kerning when a cross-stream subtable follows', function() {
                const font = makeFont(makeKern(version, [horizontal, pairs], [crossStream, crossStreamPairs]));
                assert.deepEqual(font.kerningPairs, { '1,2': 100, '2,3': -50 });
                assert.deepEqual(getPositions(font, 'abcd').map(([x]) => x), [0, 600, 1050, 1550]);
            });
        });
    }

    it('ignores variation kerning in version 1', function() {
        const font = makeFont(makeKern(1, [0x2000, pairs]));
        assert.deepEqual(font.kerningPairs, {});
        assert.deepEqual(getPositions(font, 'abcd'), unkerned);
    });

    describe('cross-stream kerning', function() {
        const font = makeFont(makeKern(0, [0x0005, [[1, 2, 100], [2, 2, 50], [2, 3, -30], [3, 1, -32768]]]));

        it('adds up until it is reset', function() {
            assert.deepEqual(getPositions(font, 'abbcdcab').map(([, y]) => y), [0, -100, -150, -120, -120, -120, 0, -100]);
        });

        it('is scaled and relative to the given baseline', function() {
            assert.deepEqual(getPositions(font, 'abca', { y: 40, fontSize: 100 }), [[0, 40], [50, 30], [100, 33], [150, 40]]);
        });

        it('moves the outlines up', function() {
            const boxes = font.getPaths('ab', 0, 0, 1000).map(path => path.getBoundingBox());
            assert.deepEqual(boxes.map(({ x1, y1, y2 }) => [x1, y1, y2]), [[0, -100, 0], [500, -200, -100]]);
            assert.equal(font.getPath('ab', 0, 0, 1000).getBoundingBox().y1, -200);
        });

        it('does not change letter spacing', function() {
            assert.deepEqual(getPositions(font, 'abc', { letterSpacing: 0.1 }), [[0, 0], [600, -100], [1200, -70]]);
            assert.deepEqual(getPositions(font, 'abc', { tracking: 100 }), [[0, 0], [600, -100], [1200, -70]]);
        });

        it('is off when kerning is disabled', function() {
            assert.deepEqual(getPositions(font, 'abcd', { kerning: false }), unkerned);
        });

        it('is not combined with GPOS kerning', function() {
            const gposFont = parse(readFileSync('./test/fonts/IBMPlexSansVar-Roman.woff'));
            const [A, V] = gposFont.stringToGlyphIndexes('AV');
            gposFont.crossStreamKerningPairs = { [`${A},${V}`]: 100 };
            assert.deepEqual(getPositions(gposFont, 'AV').map(([, y]) => y), [0, 0]);
        });
    });
});
