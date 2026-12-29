/**
 * Licensed Hebrew fonts shipped with the app under public/studio-fonts/: SIL Open Font License 1.1 (licence texts
 * in public/studio-fonts/licenses/), subset to Hebrew, Latin, digits and common marks. The demo offers all of them;
 * a live deployment offers the ones the operator registered in the approved font registry (same path and SHA-256).
 */
import type { StudioFont } from './studio'
import external from './externalFonts.json'

export const BUNDLED_FONTS: (StudioFont & { note: string })[] = [
  { id: 'c3194137-6d35-475a-8a40-fd7d5567d86a', family: 'Heebo', name: 'Heebo', note: 'נקי ומודרני', path: '/studio-fonts/Heebo.woff2', sha256: 'e3796007d2d4c0817c3e24552cada6745e8024e1b12818186c5b1476d76f933f', license: 'SIL OFL 1.1, see /studio-fonts/licenses/heebo.txt' },
  { id: '3198e1df-70ce-4c7a-8c93-e99a652c4e8e', family: 'Rubik', name: 'Rubik', note: 'עגול ונעים', path: '/studio-fonts/Rubik.woff2', sha256: 'a4960738eb013ff47c80886886a6c137658331f851c02bb3886c4163da11b538', license: 'SIL OFL 1.1, see /studio-fonts/licenses/rubik.txt' },
  { id: '384bb88f-bbd5-432e-8e28-58b50ff4d9e7', family: 'Assistant', name: 'Assistant', note: 'קליל וקריא', path: '/studio-fonts/Assistant.woff2', sha256: 'ae5dece5e0f394861793d4731017f40f248e86a1fee84961f12f32262e1d52a3', license: 'SIL OFL 1.1, see /studio-fonts/licenses/assistant.txt' },
  { id: 'cfd3d87c-207f-428c-83d7-25e011d3d4c3', family: 'SecularOne', name: 'Secular One', note: 'כבד וחזק', path: '/studio-fonts/SecularOne.woff2', sha256: 'f1e8adbb4db9e22b1639fefaeebf5df214dc8867eab386fb7467f1cdfc85cb09', license: 'SIL OFL 1.1, see /studio-fonts/licenses/secularone.txt' },
  { id: 'fb8cc666-567b-4fac-8c88-a2b2e9a83db3', family: 'SuezOne', name: 'Suez One', note: 'כותרת סריפית בולטת', path: '/studio-fonts/SuezOne.woff2', sha256: '4edf9db48d632c16c918aa728fe6f1f65d321b37694d0b58c5f89e85dc13a753', license: 'SIL OFL 1.1, see /studio-fonts/licenses/suezone.txt' },
  { id: 'e8690b60-8d42-435a-847b-adef3d1ab1e0', family: 'FrankRuhlLibre', name: 'Frank Ruhl Libre', note: 'קלאסי, עם סריפים', path: '/studio-fonts/FrankRuhlLibre.woff2', sha256: 'c6e3cecb20ffcd0cb3dd419629aa0aec1df024464528668e37806784d4707adf', license: 'SIL OFL 1.1, see /studio-fonts/licenses/frankruhllibre.txt' },
  { id: '99488b7a-4483-4e3d-85fc-15a506d4129a', family: 'Fredoka', name: 'Fredoka', note: 'שמח ועגלגל', path: '/studio-fonts/Fredoka.woff2', sha256: 'f7e0b7f45e5b69ed1da2efbf9b1c7e299c9a379b57846e46fce98a6515086625', license: 'SIL OFL 1.1, see /studio-fonts/licenses/fredoka.txt' },
  { id: '04df70af-8e12-47c4-8e84-a8119bbf9ff8', family: 'VarelaRound', name: 'Varela Round', note: 'רך וידידותי', path: '/studio-fonts/VarelaRound.woff2', sha256: 'c51897890f9be8d6f47fb132d3a53d078caeff85041838029054d7932ef87f00', license: 'SIL OFL 1.1, see /studio-fonts/licenses/varelaround.txt' },
  { id: '2f83b635-da19-4d40-8f22-109558ef02f4', family: 'MiriamLibre', name: 'Miriam Libre', note: 'גאומטרי', path: '/studio-fonts/MiriamLibre.woff2', sha256: 'a97afa7e8ea3358b20c1cc43403359452a81d2b1d32680c8a3d18a81d0c56b79', license: 'SIL OFL 1.1, see /studio-fonts/licenses/miriamlibre.txt' },
  { id: '25e99af9-3ca3-4bcc-8530-db497dad6ab6', family: 'Karantina', name: 'Karantina', note: 'צר וגבוה', path: '/studio-fonts/Karantina.woff2', sha256: 'b612336a17de318f6d6fb32dd516895310a60eaa351d57971213605e695e9f06', license: 'SIL OFL 1.1, see /studio-fonts/licenses/karantina.txt' },
  { id: '593b2de3-733d-4c97-8cda-b7730beafbd6', family: 'AmaticSC', name: 'Amatic SC', note: 'כתב יד', path: '/studio-fonts/AmaticSC.woff2', sha256: '36d454f7e20fe8266e34c8c086a0b080bbb3dbf8ba76b0cb4a3d33582355e679', license: 'SIL OFL 1.1, see /studio-fonts/licenses/amaticsc.txt' },
  { id: 'f8ca91ef-7572-42e4-82fd-321405ff6a25', family: 'PlaypenSansHebrew', name: 'Playpen Sans Hebrew', note: 'כתב יד של ילדים', path: '/studio-fonts/PlaypenSansHebrew.woff2', sha256: 'fc42e6b085516350a39048379f0efcb8b021bfc72d943ddc1acfcebe0c5fc0f6', license: 'SIL OFL 1.1, see /studio-fonts/licenses/playpensanshebrew.txt' },
  { id: 'b5148d75-0031-4841-806b-3854c24f8aee', family: 'Bellefair', name: 'Bellefair', note: 'אלגנטי', path: '/studio-fonts/Bellefair.woff2', sha256: '184ff618dc326afa518f933f461dc884ae7d4bce329e53cfbb8d21f37dd45143', license: 'SIL OFL 1.1, see /studio-fonts/licenses/bellefair.txt' },
  { id: 'e31759ec-1e83-4d63-8fbc-72992db1ea10', family: 'DavidLibre', name: 'David Libre', note: 'ספרותי', path: '/studio-fonts/DavidLibre.woff2', sha256: '4e7d135af2bf3865dc018d61fe79f6c612ccf46466c75807105b398f314a6e9a', license: 'SIL OFL 1.1, see /studio-fonts/licenses/davidlibre.txt' },
  { id: '8a6757f0-9f41-4761-8ecb-7ca25b12f20e', family: 'NotoSerifHebrew', name: 'Noto Serif Hebrew', note: 'תורני ומכובד', path: '/studio-fonts/NotoSerifHebrew.woff2', sha256: '756ede64879299d1410d7735b6f196e538150242122e2da821eeb90d23003774', license: 'SIL OFL 1.1, see /studio-fonts/licenses/notoserifhebrew.txt' },
  { id: '3d186868-3d14-4c54-8e01-cde589a31e2e', family: 'NotoSansHebrew', name: 'Noto Sans Hebrew', note: 'ניטרלי', path: '/studio-fonts/NotoSansHebrew.woff2', sha256: '82cc24de0adcddcb4a144775656e490cb0e45f4dcdfcc03a6595c37bb3487c33', license: 'SIL OFL 1.1, see /studio-fonts/licenses/notosanshebrew.txt' },
  { id: '7fc983ae-74f5-4b89-86a9-84da424fd77a', family: 'Alef', name: 'Alef', note: 'פשוט ונקי', path: '/studio-fonts/Alef.woff2', sha256: 'b3481c29929bf45f13fca5a5056719c4ac3ba7a6c74595b10f101ec77619f9ca', license: 'SIL OFL 1.1, see /studio-fonts/licenses/alef.txt' },]

/** The flyer studio's extra faces (Hafontia, Michol, Ot-Hayim). The files are not in this repository: scripts/fetch-fonts.mjs
 *  brings them from storage before a build. `group` and `style` are what the picker shows. */
export interface FontMeta { group: string; style: string; cat: string; src: string }
export const EXTERNAL_FONTS: StudioFont[] = external.map((f) => ({ id: f.id, family: f.family, name: `${f.group} ${f.style}`, path: `/studio-fonts/${f.file}`, sha256: f.sha256, license: `ראו /studio-fonts/licenses/external.txt (${f.src})` }))
const OFL_CAT: Record<string, string> = { AmaticSC: 'hand', PlaypenSansHebrew: 'hand', Fredoka: 'kids', VarelaRound: 'kids', SecularOne: 'display', SuezOne: 'display', Karantina: 'display' }
export function fontMeta(f: StudioFont): FontMeta {
  const x = external.find((e) => e.sha256 === f.sha256)
  return x ? { group: x.group, style: x.style, cat: x.cat, src: x.src } : { group: f.name, style: 'רגיל', cat: OFL_CAT[f.family] ?? 'text', src: 'ofl' }
}

/* ---------- weights: one font, several thicknesses ---------- */
export type Weight = 400 | 700 | 900
const HEAVY: [string, number][] = [['דק מאוד', 200], ['דק', 250], ['קל', 300], ['רגיל', 400], ['מודגש', 700], ['כבד', 850], ['שחור', 900]]
/** What a style name says: how thick, and what else it is (slanted, a sub-line). Widths carry no thickness. */
function cut(style: string) {
  const hit = HEAVY.find(([w]) => ` ${style} `.includes(` ${w} `))
  return { heavy: hit?.[1] ?? 400, rest: hit ? style.replace(hit[0], '').trim() : style }
}
/** Thin to thick, for a list of one font's styles. */
export const byThickness = (a: { style: string }, b: { style: string }) => cut(a.style).heavy - cut(b.style).heavy
const slot = (heavy: number): Weight => (heavy < 600 ? 400 : heavy < 800 ? 700 : 900)
export interface Thickness { weight: Weight; label: string; font: StudioFont }
/**
 * The thicknesses a line can take when the flyer is set in this font. A line stores 400, 700 or 900, so a font offers up to
 * three at once, and the one chosen for the flyer always keeps its own place.
 */
export function thicknesses(f: StudioFont): Thickness[] {
  const me = external.find((e) => e.sha256 === f.sha256)
  if (!me) return []
  const mine = cut(me.style), at = new Map<Weight, { far: number; label: string; font: StudioFont }>()
  external.forEach((e, i) => {
    const c = cut(e.style), w = slot(c.heavy)
    if (e.src !== me.src || e.group !== me.group || c.rest !== mine.rest) return
    const far = e === me ? -1 : Math.abs(c.heavy - w)
    if (far < (at.get(w)?.far ?? Infinity)) at.set(w, { far, label: e.style, font: e === me ? f : EXTERNAL_FONTS[i] })
  })
  return ([400, 700, 900] as const).flatMap((weight) => { const x = at.get(weight); return x ? [{ weight, label: x.label, font: x.font }] : [] })
}
/** Google faces that hold every thickness in one file, up to the heaviest they have. */
const VARIABLE: Record<string, Weight> = { Heebo: 900, Rubik: 900, Assistant: 900, FrankRuhlLibre: 900, NotoSansHebrew: 900, NotoSerifHebrew: 900, PlaypenSansHebrew: 900, Fredoka: 700, MiriamLibre: 700 }
/** What the person may choose for one line. A font with a single thickness offers nothing. No font means the default, Heebo. */
export function weightChoices(f: StudioFont | null): { weight: Weight; label: string }[] {
  const own = f ? thicknesses(f) : []
  const top = own.length ? 0 : VARIABLE[f?.family ?? 'Heebo'] ?? 0
  const list = own.length ? own : ([[400, 'רגיל'], [700, 'מודגש'], [900, 'שחור']] as const).filter(([w]) => w <= top).map(([weight, label]) => ({ weight, label }))
  return list.length > 1 ? list.map(({ weight, label }) => ({ weight, label })) : []
}
/** The thickness that draws exactly this face; null when the font has only one, and the number makes no difference. */
export const weightOf = (f: StudioFont | null): Weight | null => (f ? thicknesses(f).find((x) => x.font === f)?.weight ?? null : null)
/** The choice in force for a stored number: the nearest one the font has. */
export const nearestWeight = <T extends { weight: Weight }>(list: T[], w: number): T | undefined => [...list].sort((a, b) => Math.abs(a.weight - w) - Math.abs(b.weight - w))[0]
