import assert from 'assert';
import { parse } from '../src/opentype.mjs';
import { readFileSync } from 'fs';
const loadSync = (url, opt) => parse(readFileSync(url), opt);

describe('SVG glyph rendering outside the browser', function() {
    it('leaves SVG images undefined so glyphs fall back to outlines', async function() {
        if (typeof DOMParser !== 'undefined' && typeof document !== 'undefined' && typeof Image !== 'undefined') {
            this.skip();
            return;
        }

        const font = loadSync('./test/fonts/TestSVGgzip.otf');
        const pending = font.svgImages.getAsync(3);
        if (pending) await pending.catch(() => {});
        assert.strictEqual(pending, undefined);

        const path = font.getPath('\u{1F600}', 0, 0, 72);
        assert.ok(path.commands.length > 0);
    });
});
