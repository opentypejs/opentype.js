import assert from 'assert';
import svg from '../../src/tables/svg.mjs';
import { readFileSync } from 'fs';
import { parse } from '../../src/opentype.mjs';
import { decodeSvgDocument } from '../../src/svgimages.mjs';
const loadSync = (url, opt) => parse(readFileSync(url), opt);

/** @typedef {import('../src/tables/svg.mjs').SVGTable} SVGTable */

describe('tables/svg.mjs', function () {
    /**
     * @type {Array<SVGTable>}
     */
    const svgTables = [
        './test/fonts/TestSVGgradientTransform.otf',
        './test/fonts/TestSVGgzip.otf',
        './test/fonts/TestSVGmultiGlyphs.otf',
    ].map((fontPath) => loadSync(fontPath).tables.svg);

    it('can parse SVG table', async () => {
        for (const svgTable of svgTables) {
            /** @type {Map<Uint8Array, Array<number>>} */
            const documentGlyphs = new Map();
            for (const [glyphId, svgDocBytes] of svgTable) {
                let glyphIds = documentGlyphs.get(svgDocBytes);
                if (glyphIds === undefined) {
                    glyphIds = [];
                    documentGlyphs.set(svgDocBytes, glyphIds);
                }
                glyphIds.push(glyphId);
            }
            for (const [svgDocBytes, glyphIds] of documentGlyphs) {
                const svgDocText = await decodeSvgDocument(svgDocBytes);
                assert(svgDocText.startsWith('<svg '));
                for (const glyphId of glyphIds) {
                    assert(svgDocText.includes(` id="glyph${glyphId.toString()}"`));
                }
                assert(svgDocText.endsWith('</svg>'));
            }
        }
    });

    /**
     * Builds an SVG table whose document records point into one list of one-byte documents.
     * @param {Array<[number, number, number]>} records - [startGlyphID, endGlyphID, document index]
     * @param {number} numDocuments
     */
    function makeSvgTableBytes(records, numDocuments) {
        const documentsOffset = 2 + records.length * 12;
        const bytes = new Uint8Array(10 + documentsOffset + numDocuments);
        const view = new DataView(bytes.buffer);
        view.setUint32(2, 10);
        view.setUint16(10, records.length);
        records.forEach(([start, end, doc], i) => {
            const record = 12 + i * 12;
            view.setUint16(record, start);
            view.setUint16(record + 2, end);
            view.setUint32(record + 4, documentsOffset + doc);
            view.setUint32(record + 8, 1);
        });
        for (let doc = 0; doc < numDocuments; doc++) {
            bytes[10 + documentsOffset + doc] = 0x61 + doc;
        }
        return new DataView(bytes.buffer);
    }

    it('maps each glyph of overlapping document records once, to the record that starts first', () => {
        const svgTable = svg.parse(makeSvgTableBytes([[5, 9, 1], [0, 6, 0]], 2), 0);
        assert.deepStrictEqual([...svgTable.keys()], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
        assert.equal(svgTable.get(6)[0], 0x61);
        assert.equal(svgTable.get(7)[0], 0x62);
    });

    it('parses many document records that each cover every glyph quickly', () => {
        const records = Array.from({ length: 2560 }, () => [0, 0xFFFF, 0]);
        const start = Date.now();
        const svgTable = svg.parse(makeSvgTableBytes(records, 1), 0);
        assert.equal(svgTable.size, 0x10000);
        assert(Date.now() - start < 1000);
    });

    it('writes document records in glyph ID order', () => {
        const doc = new Uint8Array([0x61]);
        const svgTable = new Map([[10, doc], [2, new Uint8Array([0x62])], [3, doc]]);
        const bytes = new Uint8Array(svg.make(svgTable).encode());
        const view = new DataView(bytes.buffer);
        const starts = Array.from({ length: view.getUint16(10) }, (_, i) => view.getUint16(12 + i * 12));
        assert.deepStrictEqual(starts, [2, 3, 10]);
    });

    it('can make SVG table', () => {
        for (const svgTable of svgTables) {
            const bytes = new Uint8Array(svg.make(svgTable).encode());
            const data = new DataView(bytes.buffer);
            assert.deepStrictEqual(svg.parse(data, bytes.byteOffset), svgTable);
        }
    });
});
