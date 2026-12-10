// Local UI acceptance sweep (no network beyond localhost). NOT staging acceptance.
// Usage: node tests/acceptance/ui-sweep.mjs <demo-url> <live-mock-url> <out.json> [screens-dir]
//   demo-url:      a demo build (no VITE_GM_* env), e.g. http://localhost:5301/
//   live-mock-url: a live build with VITE_GM_SUPABASE_URL=https://mockproject00000000.supabase.co,
//                  every *.supabase.co call answered here by request interception.
// Needs puppeteer (with its Chrome) resolvable via NODE_PATH, and axe-core from this repo's devDependencies.
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const require = createRequire(import.meta.url)
const puppeteer = require('puppeteer')
const here = path.dirname(fileURLToPath(import.meta.url))
const axeSrc = readFileSync(path.join(here, '../../node_modules/axe-core/axe.min.js'), 'utf8')
const [demoUrl, liveUrl, outFile, shotsDir] = process.argv.slice(2)
if (!demoUrl || !liveUrl || !outFile) { console.error('usage: ui-sweep.mjs <demo-url> <live-mock-url> <out.json> [screens-dir]'); process.exit(2) }
if (shotsDir) mkdirSync(shotsDir, { recursive: true })

const WIDTHS = [[390, 844, 'mobile'], [768, 1024, 'tablet'], [1440, 900, 'desktop']]
const DEMO_ROUTES = ['#/', '#/start', '#/branches', '#/campaigns', '#/c/demo', '#/c/demo/g/g2', '#/c/demo/tv', '#/dashboard/demo', '#/help', '#/login', '#/no-such-page']

// Live-mock fixture: values chosen so they cannot come from the demo campaign.
const now = Date.now(), iso = (ms) => new Date(ms).toISOString()
const CID = '00000000-0000-4000-8000-0000000000a1'
const snap = { version: 2, slug: 'qa-fixture', generated_at: iso(now - 30000),
  campaign: { id: CID, name: 'קמפיין בדיקה QA', status: 'RUNNING', theme_key: 'goodday', description: 'נתוני בדיקה בלבד', starts_at: iso(now - 7200000), end_at: iso(now + 36000000), goal: 777, goal_unit: 'מעשים טובים', name_privacy: 'initials' },
  totals: { participants: 31, points: 613, approved_reports: 97, goal_impact: 211 },
  groups: [{ id: '00000000-0000-4000-8000-0000000000b1', name: 'קבוצה אלפא', color: 'spark', points: 401, participants: 17 }, { id: '00000000-0000-4000-8000-0000000000b2', name: 'קבוצה בטא', color: 'sky', points: 212, participants: 14 }],
  missions: [{ id: '00000000-0000-4000-8000-0000000000c1', title: 'משימת בדיקה', task_kind: 'good-deed', repeat_mode: 'unlimited', verify_mode: 'MANUAL', points_per_step: 7 }],
  feed: [], people: [], modules: { goal_progress: true, group_leaderboard: true, approved_activity_feed: true } }

const result = { generated_at: new Date().toISOString(), note: 'Local builds only; every backend call mocked or absent. Not database, Edge, Turnstile or staging acceptance.', demo: [], live: [] }

async function inspect(page) {
  return page.evaluate(async (axeSrc) => {
    // eslint-disable-next-line no-eval
    if (!window.axe) (0, eval)(axeSrc)
    const ax = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } })
    const h1 = document.querySelector('h1')
    return {
      dir: document.documentElement.dir || getComputedStyle(document.body).direction,
      lang: document.documentElement.lang,
      h1: h1 ? h1.innerText.trim().slice(0, 80) : null,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      axe: ax.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, sample: v.nodes[0]?.target?.join(' ') })),
      text: document.body.innerText.slice(0, 20000),
    }
  }, axeSrc)
}

async function visit(browser, base, route, [w, h, label], intercept, tag = 'demo') {
  const page = await browser.newPage()
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 })
  const errors = [], requests = []
  page.on('pageerror', (e) => errors.push(String(e.message || e)))
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text().slice(0, 200)) })
  page.on('response', (res) => { if (res.status() >= 400 && res.url().startsWith(base)) errors.push('console: http ' + res.status() + ' ' + res.url().replace(base, '/')) })
  await page.setRequestInterception(true)
  page.on('request', (r) => {
    const u = r.url()
    if (u.startsWith(base) || u.startsWith('data:') || u.startsWith('blob:')) return r.continue()
    requests.push(r.method() + ' ' + u.replace(/\?.*/, '').slice(0, 120))
    if (intercept) return intercept(r)
    return r.abort()
  })
  await page.goto(base + route, { waitUntil: 'networkidle0', timeout: 20000 }).catch((e) => errors.push('goto: ' + e.message))
  await new Promise((r) => setTimeout(r, 3500)) // let count-up animations settle
  const info = await inspect(page)
  if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `${tag}-${label}-${route.replace(/[#/]+/g, '_') || 'home'}.png`) })
  await page.close()
  return { route, width: w, label, errors, external_requests: [...new Set(requests)], ...info }
}

const browser = await puppeteer.launch({ args: ['--no-sandbox', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--no-first-run'] })
for (const route of DEMO_ROUTES) for (const vp of WIDTHS) {
  const r = await visit(browser, demoUrl, route, vp)
  delete r.text
  result.demo.push(r)
}

// Live build. Scenario A: the snapshot exists. Scenario B: backend down. Scenario C: unknown slug.
const snapRoute = (mode) => (r) => {
  const u = r.url()
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' }
  if (r.method() === 'OPTIONS') return r.respond({ status: 204, headers: cors, body: '' })
  if (mode === 'ok' && u.includes('/snapshots-v2/qa-fixture.json')) return r.respond({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(snap) })
  if (u.includes('challenges.cloudflare.com')) return r.abort()
  if (u.includes('/storage/v1/')) return r.respond({ status: mode === 'down' ? 503 : 404, headers: cors, body: '' })
  return r.respond({ status: 503, headers: cors, contentType: 'application/json', body: '{"error":"mock"}' })
}
const DEMO_MARKERS = ['סיירת עם כלביא']
for (const vp of WIDTHS) {
  for (const [scenario, route, mode] of [['snapshot-ok', '#/c/qa-fixture', 'ok'], ['snapshot-ok-tv', '#/c/qa-fixture/tv', 'ok'], ['backend-down', '#/c/qa-fixture', 'down'], ['unknown-slug', '#/c/missing-campaign', 'ok'], ['home', '#/', 'down'], ['start', '#/start', 'down'], ['control', '#/control', 'down']]) {
    const r = await visit(browser, liveUrl, route, vp, snapRoute(mode), 'live-' + scenario)
    r.scenario = scenario
    r.shows_fixture_name = r.text.includes('קמפיין בדיקה QA')
    r.shows_fixture_participants = /(^|\D)31(\D|$)/.test(r.text)
    r.fixture_numbers_seen = ['613', '211', '777', '401', '212', '97'].filter((n) => new RegExp('(^|\\D)' + n + '(\\D|$)').test(r.text))
    // A demo name is only a leak when the page does not label it as an illustration (הדגמה).
    // The live build must never tell a real visitor that it is a demo / has no server.
    r.shows_demo_banner = /מצב הדגמה|אין שרת מחובר/.test(r.text)
    r.shows_demo_marker = DEMO_MARKERS.some((m) => r.text.includes(m)) && !r.text.includes('הדגמה')
    delete r.text
    result.live.push(r)
  }
}
await browser.close()

const all = [...result.demo, ...result.live]
result.summary = {
  pages: all.length,
  with_page_errors: all.filter((r) => r.errors.some((e) => !e.startsWith('console:'))).map((r) => `${r.scenario || 'demo'} ${r.route} @${r.width}`),
  with_console_errors: all.filter((r) => r.errors.some((e) => e.startsWith('console:'))).length,
  axe_violations: all.filter((r) => r.axe.length).map((r) => `${r.scenario || 'demo'} ${r.route} @${r.width}: ${r.axe.map((v) => `${v.id}(${v.impact})x${v.nodes}`).join(', ')}`),
  horizontal_overflow: all.filter((r) => r.overflowX > 1).map((r) => `${r.scenario || 'demo'} ${r.route} @${r.width}: ${r.overflowX}px`),
  missing_h1: all.filter((r) => !r.h1).map((r) => `${r.scenario || 'demo'} ${r.route} @${r.width}`),
  not_rtl: all.filter((r) => r.dir !== 'rtl').map((r) => `${r.scenario || 'demo'} ${r.route} @${r.width}`),
  live_demo_leak: result.live.filter((r) => r.shows_demo_marker).map((r) => `${r.scenario} @${r.width}`),
  live_demo_banner: result.live.filter((r) => r.shows_demo_banner).map((r) => `${r.scenario} @${r.width}`),
  // With 2+ groups the page shows the group board (401/212) and goal (211 of 777) instead of the participant/point totals, by design.
  live_snapshot_rendered: result.live.filter((r) => r.scenario === 'snapshot-ok').map((r) => `@${r.width}: name=${r.shows_fixture_name} numbers=${r.fixture_numbers_seen.join('/')}`),
  live_backend_down_shows_fixture: result.live.filter((r) => r.scenario === 'backend-down' && r.shows_fixture_name).length,
}
writeFileSync(outFile, JSON.stringify(result, null, 1))
console.log(JSON.stringify(result.summary, null, 1))
