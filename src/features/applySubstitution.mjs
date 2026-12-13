import { SubstitutionAction } from './featureQuery.mjs';

// Keep a multiple substitution on its original token so that character
// ranges and the positions of subsequent substitutions stay intact.
function setGlyphs(token, tag, glyphs) {
    if (Array.isArray(glyphs)) {
        if (!glyphs.length) {
            token.setState('deleted', true);
            return;
        }
        if (glyphs.length === 1) glyphs = glyphs[0];
    }
    token.setState(tag, glyphs);
}

function glyphSubstitution(action, tokens, index) {
    setGlyphs(tokens[index], action.tag, action.substitution);
}

/**
 * Apply chaining context substitution format 3
 * @param {Array} substitutions substitutions
 * @param {any} tokens a list of tokens
 * @param {number} index token index
 */
function chainingSubstitutionFormat3(action, tokens, index) {
    for(let i = 0; i < action.substitution.length; i++) {
        setGlyphs(tokens[index + i], action.tag, action.substitution[i]);
    }
}

/**
 * Apply ligature substitution format 1
 * @param {Array} substitutions substitutions
 * @param {any} tokens a list of tokens
 * @param {number} index token index
 */
function ligatureSubstitutionFormat1(action, tokens, index) {
    let token = tokens[index];
    token.setState(action.tag, action.substitution.ligGlyph);
    const compsCount = action.substitution.components.length;
    for (let i = 0; i < compsCount; i++) {
        token = tokens[index + i + 1];
        token.setState('deleted', true);
    }
}

/**
 * Supported substitutions
 */
const SUBSTITUTIONS = {
    11: glyphSubstitution,
    12: glyphSubstitution,
    21: glyphSubstitution,
    63: chainingSubstitutionFormat3,
    41: ligatureSubstitutionFormat1,
    51: chainingSubstitutionFormat3,
    52: chainingSubstitutionFormat3,
    53: chainingSubstitutionFormat3,
    61: chainingSubstitutionFormat3,
    62: chainingSubstitutionFormat3
};

/**
 * Apply substitutions to a list of tokens
 * @param {Array} substitutions substitutions
 * @param {any} tokens a list of tokens
 * @param {number} index token index
 */
function applySubstitution(action, tokens, index) {
    if (action instanceof SubstitutionAction && SUBSTITUTIONS[action.id]) {
        SUBSTITUTIONS[action.id](action, tokens, index);
    }
}

export default applySubstitution;
