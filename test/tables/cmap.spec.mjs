import assert from 'assert';
import { assembleFont, makeCmap, u16, u32 } from '../font-generation-helpers.mjs';
import { unhex } from '../testutil.mjs';
import { Parser } from '../../src/parse.mjs';
import cmap, { parseCmapTableFormat14, makeCmapTable } from '../../src/tables/cmap.mjs';
import { Font, Path, Glyph, parse } from '../../src/opentype.mjs';
import { readFileSync } from 'fs';
const loadSync = (url, opt) => parse(readFileSync(url), opt);

describe('tables/cmap.mjs', function() {

    it('can parse a CMAP format 14 table', function() {
        const cmapData =
            '000E 00000045 00000003 ' + // format, length, numVarSelectorRecords
            // varSelector[numVarSelectorRecords]: varSelector, defaultUVSOffset, nonDefaultUVSOffset
            '00FE00 00000000 0000002B' + 
            '0E0100 00000034 00000000' +
            '0E0101 00000000 0000003C' + 
            // varSelector[0] nonDefaultUVS: numUVSMappings
            '00000001 ' +
            // VariationSelector Record: unicodeValue, glyphID
            '002269 0003 ' +
            // varSelector[1] defaultUVS: numUnicodeValueRanges
            '00000001 ' +
            // UnicodeRange Record: startUnicodeValue, additionalCount
            '0082A600 ' +
            // varSelector[2] nonDefaultUVS: numUVSMappings
            '00000001 ' +
            // UnicodeRange Record: startUnicodeValue, additionalCount
            '0082A6 0002';
        const cmap = {};
        const expectedData = {
            '65024': {
                varSelector: 65024,
                nonDefaultUVS: {
                    uvsMappings: {
                        8809: { glyphID: 3, unicodeValue: 8809 }
                    }
                }
            },
            '917760': {
                varSelector: 917760,
                defaultUVS: {
                    ranges: [{ additionalCount: 0, startUnicodeValue: 33446 }]
                }
            },
            '917761': {
                varSelector: 917761,
                nonDefaultUVS: {
                    uvsMappings: {
                        33446: { glyphID: 2, unicodeValue: 33446}
                    }
                }
            }
        };
        const p = new Parser(unhex(cmapData), 0);
        p.skip('uShort'); // skip format
        assert.doesNotThrow(function() { parseCmapTableFormat14(cmap, p); });
        assert.deepEqual(cmap.varSelectorList, expectedData);
    });

    describe('cmap subtable selection', function() {
        const unicode = makeCmap(0xD55C).slice(12); // Format 4, 한 maps to glyph 1.
        const mac = [...u16(0), ...u16(262), ...u16(0), ...new Array(256).fill(0)];
        mac[6 + 0x80] = 7; // Ä in Mac Roman.

        function parseRecords(records) {
            const directory = [...u16(0), ...u16(records.length)];
            const tables = [];
            for (const [platform, encoding, table] of records) {
                const offset = 4 + 8 * records.length + tables.length;
                directory.push(...u16(platform), ...u16(encoding), ...u32(offset));
                tables.push(...table);
            }
            return cmap.parse(new DataView(new Uint8Array([...directory, ...tables]).buffer), 0);
        }

        it('prefers the Unicode map over Mac Roman as in AppleMyungjo', function() {
            const korean = [...u16(2), ...u16(526), ...new Array(522).fill(0)];
            const parsed = parseRecords([[0, 3, unicode], [1, 0, mac], [1, 3, korean]]);
            assert.equal(parsed.format, 4);
            assert.equal(parsed.glyphIndexMap[0xD55C], 1);
        });

        it('uses the Mac record’s own encoding when the Unicode format is unsupported', function() {
            const format6 = [...u16(6), ...u16(10), ...u16(0), ...u16(0), ...u16(0)];
            const parsed = parseRecords([[0, 3, format6], [1, 0, mac]]);
            assert.equal(parsed.format, 0);
            assert.equal(parsed.glyphIndexMap[0xC4], 7);
        });

        it('prefers Windows over Unicode and Mac Roman regardless of record order', function() {
            const windows = makeCmap(0x41).slice(12);
            const records = [[0, 3, unicode], [1, 0, mac], [3, 1, windows]];
            for (const order of [records, records.slice().reverse()]) {
                assert.equal(parseRecords(order).glyphIndexMap[0x41], 1);
            }
        });

        it('keeps a non-default variation mapping alongside the Unicode map', function() {
            const format14 = [
                ...u16(14), ...u32(30), ...u32(1),
                0x00, 0xFE, 0x0F, ...u32(0), ...u32(21), // VS16, non-default UVS offset
                ...u32(1), 0x00, 0x27, 0x64, ...u16(5) // U+2764 U+FE0F maps to glyph 5
            ];
            const parsed = parseRecords([[0, 3, unicode], [0, 5, format14], [1, 0, mac]]);
            assert.equal(parsed.glyphIndexMap[0xD55C], 1);
            assert.equal(parsed.varSelectorList[0xFE0F].nonDefaultUVS.uvsMappings[0x2764].glyphID, 5);
        });

        it('rejects invalid format 0 lengths and truncated glyph arrays', function() {
            for (const length of [261, 263]) {
                const invalid = [...u16(0), ...u16(length), ...mac.slice(4)];
                assert.throws(() => parseRecords([[1, 0, invalid]]), /format 0.*262/);
            }
            assert.throws(() => parseRecords([[1, 0, mac.slice(0, -1)]]), /format 0.*truncated/);
        });

        it('does not read a missing format 0 glyph ID from cmap padding', function() {
            const directory = [...u16(0), ...u16(1), ...u16(1), ...u16(0), ...u32(12)];
            // assembleFont pads the table to four bytes but excludes padding from its length.
            const font = assembleFont({cmap: [...directory, ...mac.slice(0, -1)]});
            assert.throws(() => parse(font.buffer), /format 0.*truncated/);
        });

        it('identifies unsupported formats and lists format 13 among the alternatives', function() {
            const format6 = [...u16(6), ...u16(10), ...u16(0), ...u16(0), ...u16(0)];
            assert.throws(() => parseRecords([[0, 3, format6]]), /format 6.*platform 0.*encoding 3.*13/);
        });
    });

    it('can parse CMAP format 0 legacy Mac encoding', function() {
        let font;
        assert.doesNotThrow(function() {
            font = loadSync('./test/fonts/TestCMAPMacTurkish.ttf');
        });
        const testString = '“ABÇĞIİÖŞÜ”abçğıiöşüÄƒ';
        const glyphIds = [];
        const expectedGlyphIds = [200,34,35,126,176,42,178,140,181,145,201,66,67,154,177,222,74,168,182,174,123,184];
        for (let i = 0; i < testString.length; i++) {
            glyphIds.push(font.charToGlyphIndex(testString.charAt(i)));
        }
        assert.deepEqual(glyphIds, expectedGlyphIds);
    });

    describe('format 4 segment overlap', function() {
        // cmap header with one (3, 1) record at offset 12, then a format 4 sub-table whose segments
        // [start, end, idDelta] all have idRangeOffset 0. The final 0xFFFF segment is added here.
        const format4 = segments => {
            const all = segments.concat([[0xFFFF, 0xFFFF, 1]]);
            const n = all.length;
            const view = new DataView(new ArrayBuffer(12 + 16 + n * 8));
            view.setUint16(2, 1);
            view.setUint16(4, 3);
            view.setUint16(6, 1);
            view.setUint32(8, 12);
            view.setUint16(12, 4);
            view.setUint16(18, n * 2);
            all.forEach(([start, end, delta], i) => {
                view.setUint16(26 + i * 2, end);
                view.setUint16(28 + n * 2 + i * 2, start);
                view.setInt16(28 + n * 4 + i * 2, delta);
            });
            return view;
        };

        it('lets the earlier segment win where segments overlap', function() {
            const parsed = cmap.parse(format4([[0x41, 0x42, 1], [0x42, 0x43, 10]]), 0);
            assert.deepEqual(parsed.glyphIndexMap, { 0x41: 0x42, 0x42: 0x43, 0x43: 0x4D });
        });

        it('maps each code point once however many segments overlap', function() {
            const parsed = cmap.parse(format4(new Array(32766).fill([0, 0xFFFE, 0])), 0);
            assert.equal(Object.keys(parsed.glyphIndexMap).length, 0xFFFF);
        });
    });

    it('can parse CMAP table format 13', function() {
        let font;
        assert.doesNotThrow(function() {
            font = loadSync('./test/fonts/TestCMAP13.ttf');
        });
        const testString = 'U\u13EF\u{1203C}\u{1FA00}';
        const glyphIds = font.stringToGlyphIndexes(testString);
        const expectedGlyphIds = [1,2,3,4];
        assert.deepEqual(glyphIds, expectedGlyphIds);
    });

    // Helper: create a mock GlyphSet for makeCmapTable
    function mockGlyphs(glyphDefs) {
        // glyphDefs: array of { unicodes: [number, ...] }
        return {
            length: glyphDefs.length,
            get(i) {
                const def = glyphDefs[i];
                return { ...def, unicode: def.unicodes[0] };
            }
        };
    }

    describe('makeCmapTable Format 4 segment limit', function() {
        for (const { mappingCount, format4Length, format4SegmentCount, expectedFormat } of [
            { mappingCount: 8188, format4Length: 65528, format4SegmentCount: 8189, expectedFormat: 4 },
            { mappingCount: 8189, format4Length: 24, format4SegmentCount: 1, expectedFormat: 12 }
        ]) {
            it(`preserves ${mappingCount} BMP mappings in Format ${expectedFormat}`, function() {
                const glyphDefs = [{ unicodes: [] }]; // .notdef
                const expectedGlyphIndexMap = {};
                for (let glyphIndex = 1; glyphIndex <= mappingCount; glyphIndex++) {
                    const codePoint = 2 * glyphIndex; // Leave a gap so segments cannot merge.
                    glyphDefs.push({ unicodes: [codePoint] });
                    expectedGlyphIndexMap[codePoint] = glyphIndex;
                }

                const data = new DataView(Uint8Array.from(makeCmapTable(mockGlyphs(glyphDefs)).encode()).buffer);
                const format4Offset = data.getUint32(8);
                assert.strictEqual(data.getUint16(format4Offset), 4);
                assert.strictEqual(data.getUint16(format4Offset + 2), format4Length);
                assert.strictEqual(data.getUint16(format4Offset + 6), 2 * format4SegmentCount);
                if (expectedFormat === 12) {
                    assert.strictEqual(data.getUint32(16), format4Offset + format4Length);
                    assert.strictEqual(data.getUint16(format4Offset + 14), 0xFFFF); // endCode
                    assert.strictEqual(data.getUint16(format4Offset + 18), 0xFFFF); // startCode
                }

                const parsed = cmap.parse(data, 0);
                assert.strictEqual(parsed.format, expectedFormat);
                assert.deepStrictEqual(parsed.glyphIndexMap, expectedGlyphIndexMap);
            });
        }
    });

    describe('makeCmapTable segment merging', function() {
        it('merges contiguous codepoints with same delta into one segment', function() {
            // Glyphs: .notdef (index 0), A=65 (index 1), B=66 (index 2), C=67 (index 3)
            // All have contiguous unicodes and contiguous glyph indices → same delta
            const glyphs = mockGlyphs([
                { unicodes: [] },       // .notdef
                { unicodes: [65] },     // A → glyph 1
                { unicodes: [66] },     // B → glyph 2
                { unicodes: [67] },     // C → glyph 3
            ]);

            const t = makeCmapTable(glyphs);
            // Should be 1 merged segment (65-67) + terminator = 2 segments
            assert.equal(t.segments.length, 2, `Expected 2 segments (1 merged + terminator), got ${t.segments.length}`);
            // Verify the merged segment covers the full range
            assert.equal(t.segments[0].start, 65);
            assert.equal(t.segments[0].end, 67);
        });

        it('does NOT merge non-contiguous codepoints', function() {
            // A=65 (index 1), C=67 (index 2) — gap in codepoints
            const glyphs = mockGlyphs([
                { unicodes: [] },
                { unicodes: [65] },     // A → glyph 1
                { unicodes: [67] },     // C → glyph 2 (skips B=66)
            ]);

            const t = makeCmapTable(glyphs);
            // 2 separate segments + terminator = 3
            assert.equal(t.segments.length, 3);
        });

        it('does NOT merge segments with different deltas', function() {
            // A=65 (index 1), B=66 (index 3) — contiguous codepoints but non-contiguous glyph indices
            const glyphs = mockGlyphs([
                { unicodes: [] },
                { unicodes: [65] },     // A → glyph 1, delta = -(65-1) = -64
                { unicodes: [] },       // glyph 2 (no unicode)
                { unicodes: [66] },     // B → glyph 3, delta = -(66-3) = -63
            ]);

            const t = makeCmapTable(glyphs);
            // Different deltas → 2 separate segments + terminator = 3
            assert.equal(t.segments.length, 3);
        });

        it('merges segments near 0xFFFF as long as end does not reach the BMP terminator', function() {
            // 0xFFFD (index 1) and 0xFFFE (index 2) — contiguous with same delta
            // But merging would make end=0xFFFE which is < 0xFFFF, so it SHOULD merge
            // Only end === 0xFFFF is reserved for the terminator
            const glyphs = mockGlyphs([
                { unicodes: [] },
                { unicodes: [0xFFFD] },     // glyph 1
                { unicodes: [0xFFFE] },     // glyph 2
            ]);

            const t = makeCmapTable(glyphs);
            // Should merge: end=0xFFFE < 0xFFFF → 1 merged segment + terminator = 2
            assert.equal(t.segments.length, 2);
            assert.equal(t.segments[0].start, 0xFFFD);
            assert.equal(t.segments[0].end, 0xFFFE);
        });

        it('handles glyphs with multiple unicodes', function() {
            // Glyph 1 has two unicodes: 65 (A) and 100 (d)
            const glyphs = mockGlyphs([
                { unicodes: [] },
                { unicodes: [65, 100] },
            ]);

            const t = makeCmapTable(glyphs);
            // Two non-contiguous codepoints → 2 segments + terminator = 3
            assert.equal(t.segments.length, 3);
        });

        it('round-trips A-Z through toArrayBuffer and parse', function() {
            const notdefGlyph = new Glyph({
                name: '.notdef',
                advanceWidth: 650,
                path: new Path()
            });
            const glyphs = [notdefGlyph];
            for (let i = 0; i < 26; i++) {
                glyphs.push(new Glyph({
                    name: String.fromCharCode(65 + i),
                    unicode: 65 + i,
                    advanceWidth: 650,
                    path: new Path()
                }));
            }
            const font = new Font({
                familyName: 'TestFont',
                styleName: 'Regular',
                unitsPerEm: 1000,
                ascender: 800,
                descender: -200,
                glyphs: glyphs
            });
            const buffer = font.toArrayBuffer();
            const parsedFont = parse(buffer);

            for (let i = 0; i < 26; i++) {
                const char = String.fromCharCode(65 + i);
                const glyphIndex = parsedFont.charToGlyphIndex(char);
                assert.equal(glyphIndex, i + 1, `charToGlyphIndex('${char}') should be ${i + 1}, got ${glyphIndex}`);
            }
        });

        it('merges contiguous non-BMP segments for Format 12', function() {
            // Three contiguous emoji codepoints: U+1F600, U+1F601, U+1F602
            const glyphs = mockGlyphs([
                { unicodes: [] },
                { unicodes: [0x1F600] },    // glyph 1
                { unicodes: [0x1F601] },    // glyph 2
                { unicodes: [0x1F602] },    // glyph 3
            ]);

            const t = makeCmapTable(glyphs);
            assert.equal(t.numTables, 2); // Format 4 + Format 12
            // Non-BMP: segments above 0xFFFF are not subject to 0xFFFF guard
            // Should merge into 1 segment + terminator = 2
            assert.equal(t.segments.length, 2);
            assert.equal(t.segments[0].start, 0x1F600);
            assert.equal(t.segments[0].end, 0x1F602);
        });
    });
});