/**
 * Apply Latin ligature feature to a range of tokens
 */

import { ContextParams } from '../../tokenizer.mjs';
import applySubstitution from '../applySubstitution.mjs';

// @TODO: use commonFeatureUtils.js for reduction of code duplication
// once #564 has been merged.

/**
 * Update context params
 * @param {any} tokens a list of tokens
 * @param {number} index current item index
 */
function getContextParams(tokens, index) {
    const context = tokens.map(token => token.activeState.value);
    return new ContextParams(context, index || 0);
}

/**
 * Apply Latin ligatures to a context range
 * @param {ContextRange} range a range of tokens
 * @param {Object} [lookup] one lookup when interleaving Latin features
 */
function latinLigature(range, lookup) {
    const script = 'latn';
    let tokens = this.tokenizer.getRangeTokens(range);
    // A prior lookup may already have consumed part of the word.
    if (lookup) tokens = tokens.filter(token => !token.state.deleted);
    let contextParams = getContextParams(tokens);
    for(let index = 0; index < contextParams.context.length; index++) {
        contextParams.setCurrentIndex(index);
        let substitutions = this.query.lookupFeature({
            tag: 'liga', script, contextParams, lookup
        });
        if (substitutions.length) {
            for(let i = 0; i < substitutions.length; i++) {
                const action = substitutions[i];
                applySubstitution(action, tokens, index);
            }
            contextParams = getContextParams(tokens);
        }
    }
}

export default latinLigature;
