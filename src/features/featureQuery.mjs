/**
 * Query a feature by some of it's properties to lookup a glyph substitution.
 */

import { ContextParams } from '../tokenizer.mjs';
import { isTashkeelArabicChar } from '../char.mjs';

/**
 * Create feature query instance
 * @param {Font} font opentype font instance
 */
function FeatureQuery(font) {
    this.font = font;
    this.features = {};
}

/**
 * @typedef SubstitutionAction
 * @type Object
 * @property {number} id substitution type
 * @property {string} tag feature tag
 * @property {any} substitution substitution value(s)
 */

/**
 * Create a substitution action instance
 * @param {SubstitutionAction} action
 */
function SubstitutionAction(action) {
    this.id = action.id;
    this.tag = action.tag;
    this.substitution = action.substitution;
}

/**
 * Lookup a coverage table
 * @param {number} glyphIndex glyph index
 * @param {CoverageTable} coverage coverage table
 */
function lookupCoverage(glyphIndex, coverage) {
    if (!glyphIndex) return -1;
    switch (coverage.format) {
        case 1:
            return coverage.glyphs.indexOf(glyphIndex);

        case 2: {
            let ranges = coverage.ranges;
            for (let i = 0; i < ranges.length; i++) {
                const range = ranges[i];
                if (glyphIndex >= range.start && glyphIndex <= range.end) {
                    let offset = glyphIndex - range.start;
                    return range.index + offset;
                }
            }
            break;
        }
        default:
            return -1; // not found
    }
    return -1;
}

/**
 * Handle a single substitution - format 1
 * @param {ContextParams} contextParams context params to lookup
 */
function singleSubstitutionFormat1(glyphIndex, subtable) {
    let substituteIndex = lookupCoverage(glyphIndex, subtable.coverage);
    if (substituteIndex === -1) return null;
    return glyphIndex + subtable.deltaGlyphId;
}

/**
 * Handle a single substitution - format 2
 * @param {ContextParams} contextParams context params to lookup
 */
function singleSubstitutionFormat2(glyphIndex, subtable) {
    let substituteIndex = lookupCoverage(glyphIndex, subtable.coverage);
    if (substituteIndex === -1) return null;
    return subtable.substitute[substituteIndex];
}

/**
 * Lookup a list of coverage tables
 * @param {any} coverageList a list of coverage tables
 * @param {ContextParams} contextParams context params to lookup
 */
function lookupCoverageList(coverageList, contextParams) {
    let lookupList = [];
    for (let i = 0; i < coverageList.length; i++) {
        const coverage = coverageList[i];
        let glyphIndex = contextParams.current;
        glyphIndex = Array.isArray(glyphIndex) ? glyphIndex[0] : glyphIndex;
        const lookupIndex = lookupCoverage(glyphIndex, coverage);
        if (lookupIndex !== -1) {
            lookupList.push(lookupIndex);
        }
    }
    if (lookupList.length !== coverageList.length) return -1;
    return lookupList;
}

/**
 * Handle chaining context substitution - format 3
 * @param {ContextParams} contextParams context params to lookup
 */
function chainingSubstitutionFormat3(contextParams, subtable) {
    const lookupsCount = (
        subtable.inputCoverage.length +
        subtable.lookaheadCoverage.length +
        subtable.backtrackCoverage.length
    );
    if (contextParams.context.length < lookupsCount) return [];
    // INPUT LOOKUP //
    let inputLookups = lookupCoverageList(
        subtable.inputCoverage, contextParams
    );
    if (inputLookups === -1) return [];
    // LOOKAHEAD LOOKUP //
    const lookaheadOffset = subtable.inputCoverage.length - 1;
    if (contextParams.lookahead.length < subtable.lookaheadCoverage.length) return [];
    let lookaheadContext = contextParams.lookahead.slice(lookaheadOffset);
    while (lookaheadContext.length && isTashkeelArabicChar(lookaheadContext[0].char)) {
        lookaheadContext.shift();
    }
    const lookaheadParams = new ContextParams(lookaheadContext, 0);
    let lookaheadLookups = lookupCoverageList(
        subtable.lookaheadCoverage, lookaheadParams
    );
    // BACKTRACK LOOKUP //
    let backtrackContext = [].concat(contextParams.backtrack);
    backtrackContext.reverse();
    while (backtrackContext.length && isTashkeelArabicChar(backtrackContext[0].char)) {
        backtrackContext.shift();
    }
    if (backtrackContext.length < subtable.backtrackCoverage.length) return [];
    const backtrackParams = new ContextParams(backtrackContext, 0);
    let backtrackLookups = lookupCoverageList(
        subtable.backtrackCoverage, backtrackParams
    );
    const contextRulesMatch = (
        inputLookups.length === subtable.inputCoverage.length &&
        lookaheadLookups.length === subtable.lookaheadCoverage.length &&
        backtrackLookups.length === subtable.backtrackCoverage.length
    );
    let substitutions = [];
    if (contextRulesMatch) {
        for (let i = 0; i < subtable.lookupRecords.length; i++) {
            const lookupRecord = subtable.lookupRecords[i];
            const lookupListIndex = lookupRecord.lookupListIndex;
            const lookupTable = this.getLookupByIndex(lookupListIndex);
            for (let s = 0; s < lookupTable.subtables.length; s++) {
                let subtable = lookupTable.subtables[s];
                let lookup;
                let substitutionType = this.getSubstitutionType(lookupTable, subtable);

                if (substitutionType === '71') {
                    // This is an extension subtable, so lookup the target subtable
                    substitutionType = this.getSubstitutionType(subtable, subtable.extension);
                    lookup = this.getLookupMethod(subtable, subtable.extension);
                    subtable = subtable.extension;
                } else {
                    lookup = this.getLookupMethod(lookupTable, subtable);
                }

                if (substitutionType === '12') {
                    const glyphIndex = contextParams.get(lookupRecord.sequenceIndex);
                    const substitution = lookup(glyphIndex);
                    if (substitution) substitutions.push(substitution);
                } else if (substitutionType === '21') {
                    const glyphIndex = contextParams.get(lookupRecord.sequenceIndex);
                    const substitution = lookup(glyphIndex);
                    if (substitution) substitutions.push(substitution);
                } else {
                    throw new Error(`Substitution type ${substitutionType} is not supported in chaining substitution`);
                }
            }
        }
    }
    return substitutions;
}

/**
 * Get the class of a glyph; glyphs not in the class definition are class 0
 * @param {FeatureQuery} query feature query
 * @param {object} classDef class definition table
 * @param {number} glyphIndex glyph index
 */
function getGlyphClass(query, classDef, glyphIndex) {
    if (!classDef) return 0;
    return query.font.substitution.getGlyphClass(classDef, glyphIndex);
}

/**
 * Check whether the start of a glyph sequence matches a list of values
 * @param {Array} glyphs glyph indexes to check
 * @param {Array} values expected glyph indexes or classes
 * @param {Function} getValue maps a glyph index to the value to compare
 */
function matchesSequence(glyphs, values, getValue) {
    if (glyphs.length < values.length) return false;
    for (let i = 0; i < values.length; i++) {
        if (getValue(glyphs[i]) !== values[i]) return false;
    }
    return true;
}

/**
 * Match the input, backtrack and lookahead of a (chaining) context rule
 * @param {ContextParams} contextParams context params, current glyph is the first input glyph
 * @param {object} rule rule with input, and for chaining rules backtrack and lookahead
 * @param {object} getValue functions mapping a glyph index to the compared value, per sequence
 */
function matchesContextRule(contextParams, rule, getValue) {
    // The first input glyph is matched by the coverage table, the rule lists the rest.
    if (!matchesSequence(contextParams.lookahead, rule.input, getValue.input)) return false;
    if (rule.backtrack && rule.backtrack.length) {
        // Backtrack glyphs are listed starting from the glyph closest to the input sequence.
        const backtrack = [].concat(contextParams.backtrack).reverse();
        if (!matchesSequence(backtrack, rule.backtrack, getValue.backtrack)) return false;
    }
    if (rule.lookahead && rule.lookahead.length) {
        const lookahead = contextParams.lookahead.slice(rule.input.length);
        if (!matchesSequence(lookahead, rule.lookahead, getValue.lookahead)) return false;
    }
    return true;
}

/**
 * Apply the lookup records of a matched context rule to its input sequence
 * @param {Array} inputSequence glyph indexes of the matched input sequence
 * @param {Array} lookupRecords sequence lookup records of the rule
 * @returns {Array} the input sequence with the nested substitutions applied
 */
function applyContextLookupRecords(inputSequence, lookupRecords) {
    const substitutions = [].concat(inputSequence);
    for (let i = 0; i < lookupRecords.length; i++) {
        const { sequenceIndex, lookupListIndex } = lookupRecords[i];
        const lookupTable = this.getLookupByIndex(lookupListIndex);
        for (let s = 0; s < lookupTable.subtables.length; s++) {
            let subtable = lookupTable.subtables[s];
            let substitutionType = this.getSubstitutionType(lookupTable, subtable);
            let lookup;
            if (substitutionType === '71') {
                substitutionType = this.getSubstitutionType(subtable, subtable.extension);
                lookup = this.getLookupMethod(subtable, subtable.extension);
                subtable = subtable.extension;
            } else {
                lookup = this.getLookupMethod(lookupTable, subtable);
            }
            if (substitutionType !== '11' && substitutionType !== '12' && substitutionType !== '21') {
                throw new Error(`Substitution type ${substitutionType} is not supported in context substitution`);
            }
            const glyphIndex = substitutions[sequenceIndex];
            if (typeof glyphIndex !== 'number') break;
            const substitution = lookup(glyphIndex);
            if (substitution !== null && substitution !== undefined) {
                substitutions[sequenceIndex] = substitution;
                // The first subtable that applies to the glyph wins.
                break;
            }
        }
    }
    return substitutions;
}

/**
 * Handle chaining context substitution - format 1 (glyph-based)
 * @param {ContextParams} contextParams context params to lookup
 * @param {object} subtable chaining context substitution subtable
 */
function chainingSubstitutionFormat1(contextParams, subtable) {
    const glyphIndex = contextParams.current;
    const coverageIndex = lookupCoverage(glyphIndex, subtable.coverage);
    if (coverageIndex === -1) return [];
    const ruleSet = subtable.chainRuleSets[coverageIndex];
    if (!ruleSet) return [];
    const identity = glyph => glyph;
    const getValue = { input: identity, backtrack: identity, lookahead: identity };
    for (let r = 0; r < ruleSet.length; r++) {
        const rule = ruleSet[r];
        if (!matchesContextRule(contextParams, rule, getValue)) continue;
        const inputSequence = [glyphIndex].concat(rule.input);
        return applyContextLookupRecords.call(this, inputSequence, rule.lookupRecords);
    }
    return [];
}

/**
 * Handle chaining context substitution - format 2 (class-based)
 * @param {ContextParams} contextParams context params to lookup
 * @param {object} subtable chaining context substitution subtable
 */
function chainingSubstitutionFormat2(contextParams, subtable) {
    const glyphIndex = contextParams.current;
    if (lookupCoverage(glyphIndex, subtable.coverage) === -1) return [];
    const ruleSet = subtable.chainClassSet[getGlyphClass(this, subtable.inputClassDef, glyphIndex)];
    if (!ruleSet) return [];
    const getValue = {
        input: glyph => getGlyphClass(this, subtable.inputClassDef, glyph),
        backtrack: glyph => getGlyphClass(this, subtable.backtrackClassDef, glyph),
        lookahead: glyph => getGlyphClass(this, subtable.lookaheadClassDef, glyph)
    };
    for (let r = 0; r < ruleSet.length; r++) {
        const rule = ruleSet[r];
        if (!matchesContextRule(contextParams, rule, getValue)) continue;
        const inputSequence = [glyphIndex].concat(contextParams.lookahead.slice(0, rule.input.length));
        return applyContextLookupRecords.call(this, inputSequence, rule.lookupRecords);
    }
    return [];
}

/**
 * Handle ligature substitution - format 1
 * @param {ContextParams} contextParams context params to lookup
 */
function ligatureSubstitutionFormat1(contextParams, subtable) {
    // COVERAGE LOOKUP //
    let glyphIndex = contextParams.current;
    let ligSetIndex = lookupCoverage(glyphIndex, subtable.coverage);
    if (ligSetIndex === -1) return null;
    // COMPONENTS LOOKUP
    // (!) note, components are ordered in the written direction.
    let ligature;
    let ligatureSet = subtable.ligatureSets[ligSetIndex];
    for (let s = 0; s < ligatureSet.length; s++) {
        ligature = ligatureSet[s];
        for (let l = 0; l < ligature.components.length; l++) {
            const lookaheadItem = contextParams.lookahead[l];
            const component = ligature.components[l];
            if (lookaheadItem !== component) break;
            if (l === ligature.components.length - 1) return ligature;
        }
    }
    return null;
}

/**
 * Handle context substitution - format 1
 * @param {ContextParams} contextParams context params to lookup
 */
function contextSubstitutionFormat1(contextParams, subtable) {
    let glyphId = contextParams.current;
    let ligSetIndex = lookupCoverage(glyphId, subtable.coverage);
    if (ligSetIndex === -1)
        return null;
    for (const ruleSet of subtable.ruleSets) {
        for (const rule of ruleSet) {
            let matched = true;
            for (let i = 0; i < rule.input.length; i++) {
                if (contextParams.lookahead[i] !== rule.input[i]){
                    matched = false;
                    break;
                }
            }
            if (matched) {
                let substitutions = [];
                substitutions.push(glyphId);
                for (let i = 0; i < rule.input.length; i++) {
                    substitutions.push(rule.input[i]);
                }
                const parser = (substitutions, lookupRecord)=>{
                    const {lookupListIndex,sequenceIndex} = lookupRecord;
                    const {subtables} = this.getLookupByIndex(lookupListIndex);
                    for (const subtable of subtables){
                        let ligSetIndex = lookupCoverage(substitutions[sequenceIndex], subtable.coverage);
                        if (ligSetIndex !== -1){
                            substitutions[sequenceIndex] = subtable.deltaGlyphId;
                        }
                    }
                };

                for (let i = 0; i < rule.lookupRecords.length; i++) {
                    const lookupRecord = rule.lookupRecords[i];
                    parser(substitutions, lookupRecord);
                }

                return substitutions;
            }
        }
    }
    return null;
}

/**
 * Handle context substitution - format 2 (class-based)
 * @param {ContextParams} contextParams context params to lookup
 * @param {object} subtable context substitution subtable
 */
function contextSubstitutionFormat2(contextParams, subtable) {
    const glyphIndex = contextParams.current;
    if (lookupCoverage(glyphIndex, subtable.coverage) === -1) return [];
    const ruleSet = subtable.classSets[getGlyphClass(this, subtable.classDef, glyphIndex)];
    if (!ruleSet) return [];
    const getValue = { input: glyph => getGlyphClass(this, subtable.classDef, glyph) };
    for (let r = 0; r < ruleSet.length; r++) {
        const rule = ruleSet[r];
        if (!matchesContextRule(contextParams, { input: rule.classes }, getValue)) continue;
        const inputSequence = [glyphIndex].concat(contextParams.lookahead.slice(0, rule.classes.length));
        return applyContextLookupRecords.call(this, inputSequence, rule.lookupRecords);
    }
    return [];
}

/**
 * Handle context substitution - format 3
 * @param {ContextParams} contextParams context params to lookup
 */
function contextSubstitutionFormat3(contextParams, subtable) {
    if (contextParams.context.length < subtable.coverages.length) {
        return [];
    }
    // Check each coverage against the glyph at the corresponding position
    for (let i = 0; i < subtable.coverages.length; i++) {
        let glyphIndex = contextParams.get(i);
        glyphIndex = Array.isArray(glyphIndex) ? glyphIndex[0] : glyphIndex;
        if (lookupCoverage(glyphIndex, subtable.coverages[i]) === -1) {
            return [];
        }
    }
    let substitutions = [];
    for (let i = 0; i < subtable.lookupRecords.length; i++) {
        const lookupRecord = subtable.lookupRecords[i];
        const lookupListIndex = lookupRecord.lookupListIndex;
        const lookupTable = this.getLookupByIndex(lookupListIndex);
        for (let s = 0; s < lookupTable.subtables.length; s++) {
            let subtable = lookupTable.subtables[s];
            let lookup;
            let substitutionType = this.getSubstitutionType(lookupTable, subtable);

            if (substitutionType === '71') {
                // This is an extension subtable, so lookup the target subtable
                substitutionType = this.getSubstitutionType(subtable, subtable.extension);
                lookup = this.getLookupMethod(subtable, subtable.extension);
                subtable = subtable.extension;
            } else {
                lookup = this.getLookupMethod(lookupTable, subtable);
            }

            if (substitutionType === '12') {
                const glyphIndex = contextParams.get(lookupRecord.sequenceIndex);
                const substitution = lookup(glyphIndex);
                if (substitution) substitutions.push(substitution);
            } else if (substitutionType === '21') {
                const glyphIndex = contextParams.get(lookupRecord.sequenceIndex);
                const substitution = lookup(glyphIndex);
                if (substitution) substitutions.push(substitution);
            }
        }
    }
    return substitutions;
}

/**
 * Handle decomposition substitution - format 1
 * @param {number} glyphIndex glyph index
 * @param {any} subtable subtable
 */
function decompositionSubstitutionFormat1(glyphIndex, subtable) {
    let substituteIndex = lookupCoverage(glyphIndex, subtable.coverage);
    if (substituteIndex === -1) return null;
    return subtable.sequences[substituteIndex];
}

/**
 * Get default script features indexes
 */
FeatureQuery.prototype.getDefaultScriptFeaturesIndexes = function () {
    const scripts = this.font.tables.gsub.scripts;
    for (let s = 0; s < scripts.length; s++) {
        const script = scripts[s];
        if (script.tag === 'DFLT') return (
            script.script.defaultLangSys.featureIndexes
        );
    }
    return [];
};

/**
 * Get feature indexes of a specific script
 * @param {string} scriptTag script tag
 */
FeatureQuery.prototype.getScriptFeaturesIndexes = function(scriptTag) {
    const tables = this.font.tables;
    if (!tables.gsub) return [];
    if (!scriptTag) return this.getDefaultScriptFeaturesIndexes();
    const scripts = this.font.tables.gsub.scripts;
    for (let i = 0; i < scripts.length; i++) {
        const script = scripts[i];
        if (script.tag === scriptTag && script.script.defaultLangSys) {
            return script.script.defaultLangSys.featureIndexes;
        } else {
            let langSysRecords = script.langSysRecords;
            if (langSysRecords) {
                for (let j = 0; j < langSysRecords.length; j++) {
                    const langSysRecord = langSysRecords[j];
                    if (langSysRecord.tag === scriptTag) {
                        let langSys = langSysRecord.langSys;
                        return langSys.featureIndexes;
                    }
                }
            }
        }
    }
    return this.getDefaultScriptFeaturesIndexes();
};

/**
 * Map a feature tag to a gsub feature
 * @param {any} features gsub features
 * @param {string} scriptTag script tag
 */
FeatureQuery.prototype.mapTagsToFeatures = function (features, scriptTag) {
    let tags = {};
    for (let i = 0; i < features.length; i++) {
        const tag = features[i].tag;
        const feature = features[i].feature;
        tags[tag] = feature;
    }
    this.features[scriptTag].tags = tags;
};

/**
 * Get features of a specific script
 * @param {string} scriptTag script tag
 */
FeatureQuery.prototype.getScriptFeatures = function (scriptTag) {
    let features = this.features[scriptTag];
    if (Object.prototype.hasOwnProperty.call(this.features, scriptTag)) return features;
    const featuresIndexes = this.getScriptFeaturesIndexes(scriptTag);
    if (!featuresIndexes) return null;
    const gsub = this.font.tables.gsub;
    features = featuresIndexes.map(index => gsub.features[index]);
    this.features[scriptTag] = features;
    this.mapTagsToFeatures(features, scriptTag);
    return features;
};

/**
 * Get substitution type
 * @param {any} lookupTable lookup table
 * @param {any} subtable subtable
 */
FeatureQuery.prototype.getSubstitutionType = function(lookupTable, subtable) {
    const lookupType = lookupTable.lookupType.toString();
    const substFormat = subtable.substFormat.toString();
    return lookupType + substFormat;
};

/**
 * Get lookup method
 * @param {any} lookupTable lookup table
 * @param {any} subtable subtable
 */
FeatureQuery.prototype.getLookupMethod = function(lookupTable, subtable) {
    let substitutionType = this.getSubstitutionType(lookupTable, subtable);
    switch (substitutionType) {
        case '11':
            return glyphIndex => singleSubstitutionFormat1.apply(
                this, [glyphIndex, subtable]
            );
        case '12':
            return glyphIndex => singleSubstitutionFormat2.apply(
                this, [glyphIndex, subtable]
            );
        case '61':
            return contextParams => chainingSubstitutionFormat1.apply(
                this, [contextParams, subtable]
            );
        case '62':
            return contextParams => chainingSubstitutionFormat2.apply(
                this, [contextParams, subtable]
            );
        case '63':
            return contextParams => chainingSubstitutionFormat3.apply(
                this, [contextParams, subtable]
            );
        case '41':
            return contextParams => ligatureSubstitutionFormat1.apply(
                this, [contextParams, subtable]
            );
        case '21':
            return glyphIndex => decompositionSubstitutionFormat1.apply(
                this, [glyphIndex, subtable]
            );
        case '51':
            return contextParams => contextSubstitutionFormat1.apply(
                this, [contextParams, subtable]
            );
        case '52':
            return contextParams => contextSubstitutionFormat2.apply(
                this, [contextParams, subtable]
            );
        case '53':
            return contextParams => contextSubstitutionFormat3.apply(
                this, [contextParams, subtable]
            );
        default:
            throw new Error(
                `substitutionType : ${substitutionType} ` +
                `lookupType: ${lookupTable.lookupType} - ` +
                `substFormat: ${subtable.substFormat} ` +
                'is not yet supported'
            );
    }
};

/**
 * [ LOOKUP TYPES ]
 * -------------------------------
 * Single                        1;
 * Multiple                      2;
 * Alternate                     3;
 * Ligature                      4;
 * Context                       5;
 * ChainingContext               6;
 * ExtensionSubstitution         7;
 * ReverseChainingContext        8;
 * -------------------------------
 *
 */

/**
 * @typedef FQuery
 * @type Object
 * @param {string} tag feature tag
 * @param {string} script feature script
 * @param {ContextParams} contextParams context params
 * @param {Object} [lookup] restrict the feature to one of its lookup tables
 */

/**
 * Lookup a feature using a query parameters
 * @param {FQuery} query feature query
 */
FeatureQuery.prototype.lookupFeature = function (query) {
    let contextParams = query.contextParams;
    let currentIndex = contextParams.index;
    const feature = this.getFeature({
        tag: query.tag, script: query.script
    });
    if (!feature) return new Error(
        `font '${(this.font.names.unicode || this.font.names.windows || this.font.names.macintosh).fullName.en}' ` +
        `doesn't support feature '${query.tag}' ` +
        `for script '${query.script}'.`
    );
    // A caller combining features can schedule one lookup at a time in LookupList order.
    const lookups = query.lookup ? [query.lookup] : this.getFeatureLookups(feature);
    const substitutions = [].concat(contextParams.context);
    for (let l = 0; l < lookups.length; l++) {
        const lookupTable = lookups[l];
        const subtables = this.getLookupSubtables(lookupTable);
        for (let s = 0; s < subtables.length; s++) {
            let subtable = subtables[s];
            let substType = this.getSubstitutionType(lookupTable, subtable);
            let lookup;

            if (substType === '71') {
                // This is an extension subtable, so lookup the target subtable
                substType = this.getSubstitutionType(subtable, subtable.extension);
                lookup = this.getLookupMethod(subtable, subtable.extension);
                subtable = subtable.extension;
            } else {
                lookup = this.getLookupMethod(lookupTable, subtable);
            }

            let substitution;
            switch (substType) {
                case '11':
                    substitution = lookup(contextParams.current);
                    if (substitution) {
                        substitutions.splice(currentIndex, 1, new SubstitutionAction({
                            id: 11, tag: query.tag, substitution
                        }));
                    }
                    break;
                case '12':
                    substitution = lookup(contextParams.current);
                    if (substitution) {
                        substitutions.splice(currentIndex, 1, new SubstitutionAction({
                            id: 12, tag: query.tag, substitution
                        }));
                    }
                    break;
                case '63':
                    substitution = lookup(contextParams);
                    if (Array.isArray(substitution) && substitution.length) {
                        substitutions.splice(currentIndex, 1, new SubstitutionAction({
                            id: 63, tag: query.tag, substitution
                        }));
                    }
                    break;
                case '41':
                    substitution = lookup(contextParams);
                    if (substitution) {
                        substitutions.splice(currentIndex, 1, new SubstitutionAction({
                            id: 41, tag: query.tag, substitution
                        }));
                    }
                    break;
                case '21':
                    substitution = lookup(contextParams.current);
                    if (substitution) {
                        substitutions.splice(currentIndex, 1, new SubstitutionAction({
                            id: 21, tag: query.tag, substitution
                        }));
                    }
                    break;
                case '51':
                case '52':
                case '53':
                case '61':
                case '62':
                    substitution = lookup(contextParams);
                    if (Array.isArray(substitution) && substitution.length) {
                        substitutions.splice(currentIndex, 1, new SubstitutionAction({
                            id: parseInt(substType),
                            tag: query.tag,
                            substitution
                        }));
                    }
                    break;
            }
            contextParams = new ContextParams(substitutions, currentIndex);
            if (Array.isArray(substitution) && !substitution.length) continue;
            substitution = null;
        }
    }
    return substitutions.length ? substitutions : null;
};

/**
 * Checks if a font supports a specific features
 * @param {FQuery} query feature query object
 */
FeatureQuery.prototype.supports = function (query) {
    if (!query.script) return false;
    this.getScriptFeatures(query.script);
    const supportedScript = Object.prototype.hasOwnProperty.call(this.features, query.script);
    if (!query.tag) return supportedScript;
    const supportedFeature = (
        this.features[query.script].some(feature => feature.tag === query.tag)
    );
    return supportedScript && supportedFeature;
};

/**
 * Get lookup table subtables
 * @param {any} lookupTable lookup table
 */
FeatureQuery.prototype.getLookupSubtables = function (lookupTable) {
    return lookupTable.subtables || null;
};

/**
 * Get lookup table by index
 * @param {number} index lookup table index
 */
FeatureQuery.prototype.getLookupByIndex = function (index) {
    const lookups = this.font.tables.gsub.lookups;
    return lookups[index] || null;
};

/**
 * Get lookup tables for a feature
 * @param {string} feature
 */
FeatureQuery.prototype.getFeatureLookups = function (feature) {
    // TODO: memoize
    return feature.lookupListIndexes.map(this.getLookupByIndex.bind(this));
};

/**
 * Query a feature by it's properties
 * @param {any} query an object that describes the properties of a query
 */
FeatureQuery.prototype.getFeature = function getFeature(query) {
    if (!this.font) return { FAIL: 'No font was found'};
    if (!Object.prototype.hasOwnProperty.call(this.features, query.script)) {
        this.getScriptFeatures(query.script);
    }
    const scriptFeatures = this.features[query.script];
    if (!scriptFeatures) return (
        { FAIL: `No feature for script ${query.script}`}
    );
    if (!scriptFeatures.tags[query.tag]) return null;
    return this.features[query.script].tags[query.tag];
};

export default FeatureQuery;
export { FeatureQuery, SubstitutionAction };
