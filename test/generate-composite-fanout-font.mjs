/**
 * Generates a minimal TrueType font whose composite glyph references one
 * large simple glyph many times (acyclic "fan-out").
 *
 * The font contains 5 glyphs:
 *   0: .notdef — empty simple glyph
 *   1: composite with 400 components, all referencing glyph 2
 *   2: simple glyph with 65535 points whose coordinates take zero bytes
 *      (flags ON_CURVE | REPEAT | X_SAME | Y_SAME)
 *   3: simple triangle (3 points)
 *   4: composite with 2 components referencing glyph 3 (a well-formed control)
 *
 * Glyph 1 is mapped to U+0041 ('A') via a format-4 cmap subtable.
 * Flattening glyph 1 would need 400 * 65535 points; getPath() must reject it
 * instead of exhausting memory, while glyph 4 must still render normally.
 *
 * Usage: node test/generate-composite-fanout-font.mjs
 * Output: test/fonts/composite-fanout.ttf
 */

import { writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import {
    u16, u32, i16, pad,
    makeHead, makeHhea, makeMaxp, makeOS2, makeName, makeHmtx, makeCmap, makePost,
    assembleFont,
} from './font-generation-helpers.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));

const FANOUT_COMPONENTS = 400;
const LARGE_GLYPH_POINTS = 65535;

// --- glyph data (the interesting part of this font) ---

function makeComposite(glyphIndex, componentCount) {
    const glyph = [
        ...i16(-1),                             // numberOfContours = -1 (composite)
        ...i16(0), ...i16(0), ...i16(0), ...i16(0), // bbox
    ];
    for (let i = 0; i < componentCount; i += 1) {
        // ARGS_ARE_XY_OFFSETS (0x0002), plus MORE_COMPONENTS (0x0020) on all but the last
        const flags = 0x0002 | (i < componentCount - 1 ? 0x0020 : 0);
        glyph.push(...u16(flags), ...u16(glyphIndex), 0, 0); // byte dx, dy = 0
    }
    return glyph;
}

function makeGlyf() {
    // Glyph 0: .notdef — simple empty glyph (0 contours)
    const glyph0 = [
        ...i16(0),                              // numberOfContours = 0
        ...i16(0), ...i16(0), ...i16(0), ...i16(0), // xMin, yMin, xMax, yMax
    ];

    // Glyph 1: composite referencing glyph 2 FANOUT_COMPONENTS times
    const glyph1 = makeComposite(2, FANOUT_COMPONENTS);

    // Glyph 2: one contour of LARGE_GLYPH_POINTS points. Each flag byte
    // 0x39 = ON_CURVE | REPEAT | X_SAME | Y_SAME repeats up to 256 times and
    // the X_SAME / Y_SAME short-vector bits mean no coordinate bytes follow.
    const glyph2 = [
        ...i16(1),                              // numberOfContours = 1
        ...i16(0), ...i16(0), ...i16(0), ...i16(0), // bbox
        ...u16(LARGE_GLYPH_POINTS - 1),         // endPtsOfContours[0]
        ...u16(0),                              // instructionLength = 0
    ];
    for (let left = LARGE_GLYPH_POINTS; left > 0; left -= 256) {
        glyph2.push(0x39, Math.min(left, 256) - 1);
    }

    // Glyph 3: triangle (0,0) (100,0) (0,100), on-curve, word coordinates
    const glyph3 = [
        ...i16(1),                              // numberOfContours = 1
        ...i16(0), ...i16(0), ...i16(100), ...i16(100), // bbox
        ...u16(2),                              // endPtsOfContours[0]
        ...u16(0),                              // instructionLength = 0
        0x01, 0x01, 0x01,                       // flags: ON_CURVE
        ...i16(0), ...i16(100), ...i16(-100),   // x deltas
        ...i16(0), ...i16(0), ...i16(100),      // y deltas
    ];

    // Glyph 4: composite of two triangles (control)
    const glyph4 = makeComposite(3, 2);

    return [glyph0, glyph1, glyph2, glyph3, glyph4];
}

// --- assemble font ---

function buildFont() {
    const glyphs = makeGlyf().map(glyph => pad([...glyph]));

    const glyfData = [];
    const offsets = [0];
    for (const glyph of glyphs) {
        glyfData.push(...glyph);
        offsets.push(glyfData.length);
    }
    // Long loca format (indexToLocFormat = 1)
    const locaData = offsets.flatMap(o => u32(o));

    const numGlyphs = glyphs.length;
    return assembleFont({
        'head': makeHead({ indexToLocFormat: 1 }),
        'hhea': makeHhea(numGlyphs),
        'maxp': makeMaxp(numGlyphs),
        'OS/2': makeOS2(),
        'hmtx': makeHmtx(numGlyphs),
        'cmap': makeCmap(0x0041),  // 'A' → glyph 1
        'loca': locaData,
        'glyf': glyfData,
        'name': makeName('CompositeFanoutTest'),
        'post': makePost(),
    });
}

const fontBytes = buildFont();
const outPath = join(__dirname, 'fonts', 'composite-fanout.ttf');
writeFileSync(outPath, fontBytes);
console.log(`Written ${fontBytes.length} bytes to ${outPath}`);
