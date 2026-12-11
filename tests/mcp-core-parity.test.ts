// @vitest-environment node
/**
 * ws-mcp: the givemitz-mcp Edge function runs the SAME generator core as the app.
 *  1. the committed bundle (backend/unified/supabase/functions/_shared/generator-core.gen.mjs) is exactly what
 *     scripts/build-mcp-core.mjs builds from src/ today (stale bundle = failure; rebuild: npm run build:mcp-core);
 *  2. app (TypeScript) vs Edge bundle give identical output for the same inputs: analyze, buildBlueprint, validate,
 *     questionsFor, normalize of a cloned campaign, automation suggestions (app check included), box plans, flyer briefs;
 *  3. the MCP draft builders store exactly the generator's blueprint.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { analyze, questionsFor } from '../src/features/generator/analyze'
import { buildBlueprint, makeBoxes } from '../src/features/generator/build'
import { normalize, validate } from '../src/features/generator/validate'
import { buildFlyers } from '../src/features/generator/messages'
import { textToDesign } from '../src/features/generator/textToDesign'
import { LIBRARY } from '../src/features/generator/library'
import { FOLLOW_UPS } from '../src/features/generator/refine'
import { suggestAutomations } from '../src/features/glue/automationSuggestions'
// @ts-expect-error plain ES module without types (the Edge bundle)
import * as edge from '../backend/unified/supabase/functions/_shared/generator-core.gen.mjs'
// @ts-expect-error plain ES module without types (the MCP tools)
import { campaignDraft, automationsDraft, boxesDraft, flyerDraft } from '../backend/unified/supabase/functions/givemitz-mcp/tools.mjs'

const TODAY = '2026-12-11'
const PROMPTS = [
  ...LIBRARY.map((t) => t.prompt), ...FOLLOW_UPS,
  'מבצע חנוכה לסניף לשבוע, שישה שבטים, תיבת הפתעה בכל דרגה', 'קמפיין לימוד לזכר סבא משה, 30 ימים, יעד 1000 שעות',
  'פורים בבית הספר, 12 כיתות, תחרות, חידון, שעת כפל בערב האחרון', 'ספירת העומר למשפחות, מעשה טוב כל יום, תעודות',
  'יום המעשים הטובים לגן, ילדים צעירים, בלי תחרות', 'מבצע תהילים לחולים, יעד 5000 פרקים', 'x', 'קיץ לנוער: התנדבות, 4 קבוצות, 3 דרגות, פלייר חגיגי',
]

describe('MCP generator core: one source for the app and the Edge function', () => {
  it('the committed Edge bundle is fresh (built from src/ as it is now)', { timeout: 60000 }, async () => {
    // @ts-expect-error build script without types
    const { buildCore, OUT } = await import('../scripts/build-mcp-core.mjs')
    expect(await buildCore()).toBe(readFileSync(OUT, 'utf8'))
  })

  it('app and Edge produce identical drafts for the same text and day', () => {
    for (const p of PROMPTS) {
      const a = analyze(p, TODAY), e = edge.analyze(p, TODAY)
      expect(e).toEqual(a)
      const ba = buildBlueprint(a, TODAY), be = edge.buildBlueprint(e, TODAY)
      expect(be).toEqual(ba)
      expect(edge.validate(be)).toEqual(validate(ba))
      expect(edge.questionsFor(e, TODAY)).toEqual(questionsFor(a, TODAY))
      // a campaign read back from the database (gm_r57_campaign_blueprint: no calendar date, source 'clone')
      const { startDate: _drop, ...clone } = { ...ba, source: 'clone' as const }
      const na = normalize(clone, TODAY), ne = edge.normalize(clone, TODAY)
      expect(ne).toEqual(na)
      // automation suggestions: the app filters with the automations form check; every suggestion passes it, so equal
      expect(edge.suggestAutomationRules(ne)).toEqual(suggestAutomations(na))
      if (na.levels.length >= 2) for (const m of ['every', 'every-2', 'some'] as const) expect(edge.makeBoxes(ne.levels, m, ne.audience)).toEqual(makeBoxes(na.levels, m, na.audience))
      expect(edge.buildFlyers(ne, true)).toEqual(buildFlyers(na, true))
      expect(edge.textToDesign(p)).toEqual(textToDesign(p))
    }
  })

  it('the MCP draft builders store exactly what the generator builds', () => {
    for (const p of PROMPTS.slice(0, 8)) {
      const d = campaignDraft(p, { today: TODAY })
      expect(d.payload.blueprint).toEqual(buildBlueprint(analyze(p, TODAY), TODAY))
      const { startDate: _drop, ...clone } = { ...d.payload.blueprint, source: 'clone' }
      const bp = normalize(clone, TODAY)
      const ctx = { blueprint: clone }
      expect(automationsDraft(ctx, TODAY).payload.rules).toEqual(suggestAutomations(bp).filter((s) => !['grant_bonus', 'grant_box', 'publish_message'].includes(s.rule.action)))
      if (bp.levels.length >= 2) expect(boxesDraft(ctx, TODAY).payload.plan.items).toEqual(makeBoxes(bp.levels, 'every', bp.audience).items.slice(0, 8))
      expect(flyerDraft(ctx, TODAY, {}).payload.briefs).toEqual(buildFlyers(bp, false))
    }
  })
})
