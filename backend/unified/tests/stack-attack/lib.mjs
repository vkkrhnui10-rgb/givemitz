// Shared helpers for the stack attack tests (task 5 part 7). They run ONLY against the local stack (scripts/stack/README.md):
// gateway https://gmlocal0000000000000.supabase.co + site https://localhost (127.0.0.1, CA /tmp/gm-stack/ca.pem). Every helper
// creates its own users/campaigns with unique names. Without the stack every test is skipped (stackUp() tries the gateway with a
// short timeout; GM_STACK_OFF=1 forces the skip). Run: node --test backend/unified/tests/stack-attack/  (F-xx files are expected failures).
import { randomUUID, randomBytes } from 'node:crypto'
import https from 'node:https'
import { readFileSync, existsSync } from 'node:fs'

export const GW = process.env.GM_STACK_GW || 'https://gmlocal0000000000000.supabase.co'
export const SITE = process.env.GM_STACK_SITE || 'https://localhost'
const CA = process.env.GM_STACK_CA || '/tmp/gm-stack/ca.pem'
const agent = new https.Agent({ ca: existsSync(CA) ? readFileSync(CA) : undefined, keepAlive: true, maxSockets: 64 })
export const uniq = () => randomUUID().slice(0, 8)
export const hex64 = () => randomBytes(32).toString('hex')

/** Raw HTTPS request (no proxy; local stack only). Returns {status, body(json|text), headers}. */
export function req(url, { method = 'POST', headers = {}, body, timeout = 30000 } = {}) {
  return new Promise((ok, fail) => {
    const u = new URL(url)
    if (!['gmlocal0000000000000.supabase.co', 'localhost'].includes(u.hostname)) return fail(new Error('refusing non-local host ' + u.hostname))
    const data = body === undefined ? undefined : Buffer.isBuffer(body) ? body : typeof body === 'string' ? body : JSON.stringify(body)
    const r = https.request({ host: '127.0.0.1', servername: u.hostname, port: 443, path: u.pathname + u.search, method, agent, timeout,
      headers: { host: u.hostname, ...(data !== undefined ? { 'content-length': Buffer.byteLength(data) } : {}), ...headers } }, (res) => {
      const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => {
        const raw = Buffer.concat(c); let j; try { j = JSON.parse(raw.toString()) } catch { j = raw.toString() }
        ok({ status: res.statusCode, body: j, headers: res.headers, raw })
      })
    })
    r.on('timeout', () => r.destroy(new Error('timeout'))); r.on('error', fail)
    if (data !== undefined) r.write(data); r.end()
  })
}

let up
/** True when the local gateway answers within 1.5 s. */
export async function stackUp() {
  if (up !== undefined) return up
  if (process.env.GM_STACK_OFF === '1') return (up = false)
  try { const r = await req(GW + '/rest/v1/', { method: 'GET', headers: { apikey: 'sb_publishable_local' }, timeout: 1500 }); up = r.status === 200 } catch { up = false }
  return up
}
export const skipUnlessStack = async () => (await stackUp()) ? false : 'local stack not running (scripts/stack/README.md)'

/** POST to an Edge Function like the site does. */
export function fn(name, body, { token, origin = SITE, headers = {} } = {}) {
  return req(`${GW}/functions/v1/${name}`, { body, headers: { 'content-type': 'application/json', origin, apikey: 'sb_publishable_local', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers } })
}
export const api = (body, opt) => fn('campaign-api', body, opt)
export const ws = (body, opt) => fn('campaign-workspace', body, opt)

/** New account (local auth). */
export async function signup(tag = 'u') {
  const email = `atk-${tag}-${uniq()}@example.com`, password = 'pw-' + randomUUID()
  const r = await req(GW + '/auth/v1/signup', { body: { email, password }, headers: { 'content-type': 'application/json', apikey: 'sb_publishable_local' } })
  if (r.status !== 200 || !r.body.access_token) throw new Error('signup failed ' + r.status + ' ' + JSON.stringify(r.body))
  return { email, password, token: r.body.access_token, id: r.body.user.id }
}

export const draft = (over = {}) => ({
  name: `קמפיין תקיפה ${uniq()}`, org_kind: 'youth', competition: 'both', theme_key: 'midnight', duration_hours: 72, start_mode: 'now',
  goal: null, groups: [{ name: 'קבוצה א', color: 'sky' }, { name: 'קבוצה ב', color: 'coral' }],
  tasks: [{ kind: 'good-deed', title: 'משימה רגילה', description: '', points: 10, repeat: 'unlimited', approval: 'MANUAL', special: false }],
  description: 'בדיקה', name_privacy: 'hidden', ...over,
})

/** Owner creates and launches a free campaign. Returns ids for the campaign, its active run, missions and groups. */
export async function launched(owner, over = {}) {
  const c = await api({ action: 'create-campaign', client_request_id: randomUUID(), draft: draft(over) }, { token: owner.token })
  if (c.status !== 200) throw new Error('create failed ' + c.status + ' ' + JSON.stringify(c.body))
  const campaign = c.body.campaign_id
  const a = await api({ action: 'activate-free', campaign_id: campaign }, { token: owner.token })
  if (a.status !== 200) throw new Error('activate failed ' + a.status + ' ' + JSON.stringify(a.body))
  const rec = await api({ action: 'get-admin-campaign', campaign_id: campaign }, { token: owner.token })
  return { id: campaign, rec: rec.body.campaign, activate: a.body }
}

/** Participant joins (the local Turnstile accepts any challenge of 10+ characters, like a passed widget). */
export async function enroll(campaign, alias = 'משתתף ' + uniq(), group = null, extra = {}) {
  const key = hex64()
  const r = await api({ action: 'enroll-participant', campaign_id: campaign, alias, group_id: group, challenge: 'local-test-token-' + Date.now(), enrollment_key: key, ...extra })
  if (r.status !== 201) throw new Error('enroll failed ' + r.status + ' ' + JSON.stringify(r.body))
  return { ...r.body, key, alias, campaign_id: campaign }
}
export const cred = (p) => ({ campaign_id: p.campaign_id, run_id: p.run_id, profile_id: p.profile_id, device_token: p.device_token })

export async function psql(sql) {
  const { execFileSync } = await import('node:child_process')
  return execFileSync('psql', ['-X', '-At', '-h', '127.0.0.1', '-p', process.env.GM_STACK_PGPORT || '54397', '-U', 'postgres', '-d', 'gm_chain', '-c', sql], { encoding: 'utf8' }).trim()
}
