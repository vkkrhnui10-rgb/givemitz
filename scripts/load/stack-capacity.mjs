#!/usr/bin/env node
/**
 * חלק 8: איפה המערכת המקומית נחנקת. לולאה סגורה (כל "טלפון" שולח את הבקשה הבאה מיד כשהקודמת חזרה) במקביליות עולה,
 * ולכל שלב: כמה בקשות בשנייה, p50/p95/p99, ומעבד לכל תהליך. כך רואים מה נגמר קודם: תהליך ה-Deno היחיד של campaign-api,
 * השער (Node יחיד), PostgREST או Postgres. בשרת המתארח הפונקציה רצה בהרבה מופעים, ולכן תקרה של תהליך Deno אחד היא מגבלה של המכונה הזאת.
 *
 *   NO_PROXY='*' NODE_EXTRA_CA_CERTS=/tmp/gm-stack/ca.pem node scripts/load/stack-capacity.mjs [report|state|enroll] [שניות לשלב=15] [מקביליות=10,25,50,100,200]
 */
import { refuseNonLocal, newCampaign, enroll, api, ok, sleep, testIp, cpuSampler, rec, randomUUID, randomBytes, pssSnap, pssDiff, printPss } from './stack-lib.mjs'
import { pct } from './stats.mjs'

const [WHAT = 'report', SEC = '15', LEVELS = '10,25,50,100,200'] = process.argv.slice(2)
const levels = LEVELS.split(',').map(Number), sec = Number(SEC)
// משתתפים בסבב, כדי שהמגבלה לכל משתתף (R62: 60 דיווחים ואז 30 בדקה) לא תעצור את המדידה
const POOL = Number(process.env.GM_LOAD_POOL ?? 2000)
await refuseNonLocal()
const c = await newCampaign({ limit: 200000, tag: 'עומס תקרה' })
let ctx = {}
// משתתפים מוכנים מראש: אחד לכל "טלפון"
const people = []
if (WHAT !== 'enroll') for (let i = 0; i < POOL; i += 50) people.push(...(await Promise.all(Array.from({ length: Math.min(50, POOL - i) }, (_, k) => enroll(c, i + k, { ip: testIp(40000 + i + k) })))))
if (WHAT === 'state') {
  const quiz = { title: 'תקרה', description: '', cover_emoji: '🧪', scheduled_at: null, settings: { scoring: 'speed', competition: 'solo', teamScore: 'average', flow: 'board_then_reveal', boardEvery: 1, autoAdvanceSec: 0, shuffleOptions: false, streakBonus: true, lateJoin: true, theme: 'classic', campaign: { affects: true, participation: 10, ratePer100: 1, winners: [50, 30, 20], cap: 200 } },
    questions: [{ id: 'q0', kind: 'single', text: 'שאלה', options: [1, 2, 3, 4].map((k) => ({ id: 'o' + k, text: 'תשובה ' + k })), correct: ['o1'], timeSec: 60, points: 'standard' }] }
  const saved = ok(await api({ action: 'admin-live-save', campaign_id: c.cid, quiz }, { token: c.owner }), 'שמירה')
  ctx.rid = ok(await api({ action: 'admin-live-start', campaign_id: c.cid, quiz_id: saved.id, practice: true }, { token: c.owner }), 'פתיחה').runId
  for (const p of people) ok(await api({ action: 'participant-live-join', campaign_id: c.cid, run_id: c.run, profile_id: p.profile, device_token: p.token, live_run_id: ctx.rid, avatar: 'fox.1.1' }, { ip: p.ip }), 'כניסה')
}
let n = 0, rr = 0
const one = () => {
  const p = people[rr++ % Math.max(1, people.length)]
  if (WHAT === 'report') return api({ action: 'submit-report-batch', reports: [{ campaign_id: c.cid, run_id: c.run, mission_id: c.mission.id, profile_id: p.profile, device_token: p.token, client_request_id: randomUUID(), quantity: 1, answers: { quantity: 1 } }] }, { ip: p.ip, label: 'L' })
  if (WHAT === 'state') return api({ action: 'participant-live-state', campaign_id: c.cid, run_id: c.run, profile_id: p.profile, device_token: p.token, live_run_id: ctx.rid }, { ip: p.ip, label: 'L' })
  return api({ action: 'enroll-participant', campaign_id: c.cid, run_id: c.run, alias: `תקרה ${++n}`, group_id: c.groups[n % c.groups.length].id, challenge: 'local-test-token-' + Date.now(), enrollment_key: randomBytes(32).toString('hex') }, { ip: testIp(10000 + (n % 50000)), label: 'L' })
}
console.log(`# תקרה: ${WHAT}, ${sec} שניות לכל שלב\n| מקביליות | בקשות בשנייה | p50 | p95 | p99 | שגיאות | מכונה % | Postgres % | campaign-api % | שער % | PostgREST % | לקוח % | אחרים % |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|`)
const pss0 = pssSnap()
for (const lv of levels) {
  rec.delete('L')
  const cpu = cpuSampler(1000), t0 = Date.now(); let stop = false
  setTimeout(() => { stop = true }, sec * 1000)
  await Promise.all(Array.from({ length: lv }, async () => { while (!stop) await one() }))
  const wall = (Date.now() - t0) / 1000, r = rec.get('L'), cp = cpu.stop(), g = (k) => Math.round(cp[k]?.avg ?? 0)
  const bad = Object.entries(r.codes).filter(([k]) => !/^20/.test(k)).map(([k, v]) => `${k}×${v}`).join(' ') || '0'
  console.log(`| ${lv} | ${Math.round(r.times.length / wall)} | ${Math.round(pct(r.times, 50))} | ${Math.round(pct(r.times, 95))} | ${Math.round(pct(r.times, 99))} | ${bad} | ${g('machineBusy')} | ${g('postgres')} | ${g('campaign-api')} | ${g('gateway')} | ${g('postgrest')} | ${g('load-client')} | ${g('others')} |`)
  await sleep(3000)
}
printPss(pssDiff(pss0, pssSnap(), 8))
console.log(`\nJSON ${JSON.stringify({ WHAT, campaign: c.cid })}`)
process.exit(0)
