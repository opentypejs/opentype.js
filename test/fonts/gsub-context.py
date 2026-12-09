# /// script
# requires-python = ">=3.10"
# dependencies = ["fonttools>=4.50"]
# ///
"""Build gsub-context.ttf, a test font for GSUB context substitution format 2
and chaining context substitution formats 1 and 2.

Run with: uv run test/fonts/gsub-context.py

Lookup 0 is a single substitution (a->a.alt, b->b.alt, c->c.alt) that the
context lookups reference. Each context lookup substitutes a glyph that is not
the first glyph of the input sequence, so a test can check that the
substitution lands on the right position.

  ss01  lookup 1  chaining format 1  backtrack d, input a b, lookahead c: b -> b.alt
  ss02  lookup 2  chaining format 2  backtrack {e}, input {a} {b}, lookahead {c}: b -> b.alt
  ss03  lookup 3  context format 2   input {a} {b} {c}: c -> c.alt
  ccmp  lookup 2  (same as ss02, applied by default when laying out text)
"""
import io
import os

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

GLYPHS = [".notdef", "a", "b", "c", "d", "e", "a.alt", "b.alt", "c.alt"]
CMAP = {ord(ch): ch for ch in "abcde"}

GSUB_XML = """
<ttFont>
<GSUB>
  <Version value="0x00010000"/>
  <ScriptList>
    <ScriptRecord index="0">
      <ScriptTag value="DFLT"/>
      <Script>
        <DefaultLangSys>
          <ReqFeatureIndex value="65535"/>
          <FeatureIndex index="0" value="0"/>
          <FeatureIndex index="1" value="1"/>
          <FeatureIndex index="2" value="2"/>
          <FeatureIndex index="3" value="3"/>
        </DefaultLangSys>
      </Script>
    </ScriptRecord>
    <ScriptRecord index="1">
      <ScriptTag value="latn"/>
      <Script>
        <DefaultLangSys>
          <ReqFeatureIndex value="65535"/>
          <FeatureIndex index="0" value="0"/>
          <FeatureIndex index="1" value="1"/>
          <FeatureIndex index="2" value="2"/>
          <FeatureIndex index="3" value="3"/>
        </DefaultLangSys>
      </Script>
    </ScriptRecord>
  </ScriptList>
  <FeatureList>
    <FeatureRecord index="0">
      <FeatureTag value="ccmp"/>
      <Feature><LookupListIndex index="0" value="2"/></Feature>
    </FeatureRecord>
    <FeatureRecord index="1">
      <FeatureTag value="ss01"/>
      <Feature><LookupListIndex index="0" value="1"/></Feature>
    </FeatureRecord>
    <FeatureRecord index="2">
      <FeatureTag value="ss02"/>
      <Feature><LookupListIndex index="0" value="2"/></Feature>
    </FeatureRecord>
    <FeatureRecord index="3">
      <FeatureTag value="ss03"/>
      <Feature><LookupListIndex index="0" value="3"/></Feature>
    </FeatureRecord>
  </FeatureList>
  <LookupList>
    <Lookup index="0">
      <LookupType value="1"/>
      <LookupFlag value="0"/>
      <SingleSubst index="0">
        <Substitution in="a" out="a.alt"/>
        <Substitution in="b" out="b.alt"/>
        <Substitution in="c" out="c.alt"/>
      </SingleSubst>
    </Lookup>
    <Lookup index="1">
      <LookupType value="6"/>
      <LookupFlag value="0"/>
      <ChainContextSubst index="0" Format="1">
        <Coverage><Glyph value="a"/></Coverage>
        <ChainSubRuleSet index="0">
          <ChainSubRule index="0">
            <Backtrack index="0" value="d"/>
            <Input index="0" value="b"/>
            <LookAhead index="0" value="c"/>
            <SubstLookupRecord index="0">
              <SequenceIndex value="1"/>
              <LookupListIndex value="0"/>
            </SubstLookupRecord>
          </ChainSubRule>
        </ChainSubRuleSet>
      </ChainContextSubst>
    </Lookup>
    <Lookup index="2">
      <LookupType value="6"/>
      <LookupFlag value="0"/>
      <ChainContextSubst index="0" Format="2">
        <Coverage><Glyph value="a"/></Coverage>
        <BacktrackClassDef><ClassDef glyph="e" class="1"/></BacktrackClassDef>
        <InputClassDef>
          <ClassDef glyph="a" class="1"/>
          <ClassDef glyph="b" class="2"/>
        </InputClassDef>
        <LookAheadClassDef><ClassDef glyph="c" class="1"/></LookAheadClassDef>
        <ChainSubClassSet index="0" empty="1"/>
        <ChainSubClassSet index="1">
          <ChainSubClassRule index="0">
            <Backtrack index="0" value="1"/>
            <Input index="0" value="2"/>
            <LookAhead index="0" value="1"/>
            <SubstLookupRecord index="0">
              <SequenceIndex value="1"/>
              <LookupListIndex value="0"/>
            </SubstLookupRecord>
          </ChainSubClassRule>
        </ChainSubClassSet>
      </ChainContextSubst>
    </Lookup>
    <Lookup index="3">
      <LookupType value="5"/>
      <LookupFlag value="0"/>
      <ContextSubst index="0" Format="2">
        <Coverage><Glyph value="a"/></Coverage>
        <ClassDef>
          <ClassDef glyph="a" class="1"/>
          <ClassDef glyph="b" class="2"/>
          <ClassDef glyph="c" class="3"/>
        </ClassDef>
        <SubClassSet index="0" empty="1"/>
        <SubClassSet index="1">
          <SubClassRule index="0">
            <Class index="0" value="2"/>
            <Class index="1" value="3"/>
            <SubstLookupRecord index="0">
              <SequenceIndex value="2"/>
              <LookupListIndex value="0"/>
            </SubstLookupRecord>
          </SubClassRule>
        </SubClassSet>
      </ContextSubst>
    </Lookup>
  </LookupList>
</GSUB>
</ttFont>
"""


def box_glyph():
    pen = TTGlyphPen(None)
    pen.moveTo((50, 0))
    pen.lineTo((50, 500))
    pen.lineTo((450, 500))
    pen.lineTo((450, 0))
    pen.closePath()
    return pen.glyph()


def main():
    fb = FontBuilder(1000, isTTF=True)
    fb.setupGlyphOrder(GLYPHS)
    fb.setupCharacterMap(CMAP)
    fb.setupGlyf({name: box_glyph() for name in GLYPHS})
    fb.setupHorizontalMetrics({name: (500, 50) for name in GLYPHS})
    fb.setupHorizontalHeader(ascent=800, descent=-200)
    fb.setupNameTable({"familyName": "GSUB Context Test", "styleName": "Regular"})
    fb.setupOS2()
    fb.setupPost()
    fb.font.importXML(io.StringIO(GSUB_XML))
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "gsub-context.ttf")
    fb.save(out)
    print(f"wrote {out}")


if __name__ == "__main__":
    main()
