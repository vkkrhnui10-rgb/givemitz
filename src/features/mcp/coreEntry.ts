/**
 * ws-mcp: the ONE pure generator core shared by the app and the givemitz-mcp Edge function.
 * `npm run build:mcp-core` bundles this entry (rolldown, no minify) into
 *   backend/unified/supabase/functions/_shared/generator-core.gen.mjs
 * which the Edge imports. Nothing is re-implemented on the server: the same analyze → buildBlueprint → validate path the
 * generator screen uses, the same automation suggestions (glue), the same box plan (makeBoxes) and flyer briefs.
 * tests/mcp-core-parity.test.ts proves identical output and that the committed bundle is fresh.
 */
export { analyze, questionsFor } from '../generator/analyze'
export { buildBlueprint, makeBoxes } from '../generator/build'
export { normalize, validate, LIMITS } from '../generator/validate'
export { buildFlyers, buildMessages } from '../generator/messages'
export { textToDesign } from '../generator/textToDesign'
export { suggestAutomationRules } from '../glue/automationRules'
