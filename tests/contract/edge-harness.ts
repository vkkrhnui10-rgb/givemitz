/**
 * בדיקות חוזה לקוח-שרת: מריץ את קוד פונקציות הקצה האמיתי (index.ts) בתוך vm של Node, בלי Deno ובלי רשת.
 * ה-imports של כל פונקציה נטענים כמודולים אמיתיים מ-backend/unified/supabase/functions, ו-createClient מוחלף
 * ב-SDK מדומה: auth.getUser מחזיר משתמש קבוע, rpc ו-from רושמים כל קריאה ומחזירים את מה ש-db() שהבדיקה נתנה.
 * כך הבדיקה רואה בדיוק את ה-validator ואת עיצוב התשובה של השרת, ומדמה רק את מסד הנתונים.
 * אין כאן סוד אמיתי: כל ערך "סודי" הוא מחרוזת קבועה מזויפת.
 */
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { runInNewContext } from 'node:vm'
import { webcrypto } from 'node:crypto'

const FN = fileURLToPath(new URL('../../backend/unified/supabase/functions/', import.meta.url))
export const ORIGIN = 'https://app.givemitz.test'
export const PROJECT = 'https://abcdefghijklmnop.supabase.co/'

export type Db = (name: string, args: Record<string, any>) => unknown
export interface RpcCall { fn: string; name: string; args: Record<string, any> }
export interface Hit { fn: string; action: string; op: string | null; status: number }

const FAKE = 'x'.repeat(64)
const ENV: Record<string, string> = {
  SUPABASE_URL: PROJECT.slice(0, -1), SUPABASE_SERVICE_ROLE_KEY: 'fake-service-role', SUPABASE_ANON_KEY: 'sb_publishable_fake',
  GIVEMITZ_PHONE_ENABLED: 'true', GIVEMITZ_PHONE_NUMBER: '077-1234567',
  GIVEMITZ_ALLOWED_ORIGINS: ORIGIN, GIVEMITZ_PUBLISHABLE_KEY: 'sb_publishable_fake',
  GIVEMITZ_TURNSTILE_SECRET: FAKE, GIVEMITZ_RECOVERY_DERIVATION_SECRET: FAKE, GIVEMITZ_QUIZ_RT_SECRET: FAKE,
  GIVEMITZ_RATE_LIMIT_SECRET: FAKE, GIVEMITZ_PROOF_RETENTION_KEY: FAKE, GIVEMITZ_SNAPSHOT_JOB_SECRET: FAKE,
  GIVEMITZ_ALLOW_DYNAMIC_PUBLIC_READS: 'true', GIVEMITZ_ENABLE_RAFFLE_DRAWS: 'true', GIVEMITZ_ENVIRONMENT: 'staging',
  GIVEMITZ_R2_PUBLIC_ORIGIN: 'https://media.givemitz.test', GIVEMITZ_R62_RATE_LIMIT: 'off',
  // grow-make-billing: sandbox bridge to a fake Make webhook (answered below), checkout links on a fake Grow host
  GIVEMITZ_GROW_MAKE_MODE: 'sandbox', GIVEMITZ_MAKE_CHECKOUT_SECRET: FAKE, GIVEMITZ_MAKE_CHECKOUT_WEBHOOK: 'https://hook.make.test/checkout',
  GIVEMITZ_MAKE_WEBHOOK_HOSTS: 'hook.make.test', GIVEMITZ_GROW_CHECKOUT_HOSTS: 'pay.grow.test',
  // AI and real-time media stay off: the contract is the same with them off, and they would call outside services.
  GIVEMITZ_AI_LIVE_ENABLED: 'false', GIVEMITZ_QUIZ_MEDIA_ENABLED: 'false',
  // generator AI is on so its requests reach the server's validator; the quota fixture then refuses before any provider call
  GIVEMITZ_GENERATOR_AI_KEY: 'fake-key-never-sent',
  // campaign-proof: a fake private bucket (answered below with PROOF_PNG); nothing is signed for a real account
  GIVEMITZ_R2_ACCOUNT_ID: 'f'.repeat(32), GIVEMITZ_R2_PRIVATE_BUCKET: 'proofs-private', GIVEMITZ_R2_PUBLIC_BUCKET: 'media-public',
  GIVEMITZ_R2_PRIVATE_ACCESS_KEY_ID: 'FAKEACCESSKEYID00', GIVEMITZ_R2_PRIVATE_SECRET_ACCESS_KEY: FAKE,
}
/** The one stored proof photo the fake private bucket holds (any bytes: the function checks length and SHA-256, not pixels). */
export const PROOF_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8])
/** Every feature flag (…_ENABLED / ENABLE_…) is on unless ENV says otherwise; unknown names are empty, as on a fresh project. */
export function env(k: string): string {
  if (k in ENV) return ENV[k]
  return /_ENABLED$|_ENABLE_/.test(k) ? 'true' : ''
}

const ACTOR = '00000000-0000-4000-8000-000000000001'
export const USER = ACTOR
/** Parses `import {a,b as c} from './x.mjs'` lines; returns the module path and the local names. */
function importsOf(src: string) {
  const out: { from: string; names: [string, string][] }[] = []
  for (const m of src.matchAll(/^import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"];?\s*$/gm)) {
    const names = m[1].split(',').map((s) => s.trim()).filter(Boolean).map((s) => { const [a, b] = s.split(/\s+as\s+/); return [a.trim(), (b ?? a).trim()] as [string, string] })
    out.push({ from: m[2], names })
  }
  return out
}

function chain(fn: string, table: string, db: Db, calls: RpcCall[]) {
  const q: Record<string, any> = { table, ops: [] as any[] }
  const resolve = () => { const args = { ops: q.ops }; calls.push({ fn, name: 'from:' + table, args }); return wrap(db('from:' + table, args)) }
  const proxy: any = new Proxy({}, {
    get(_t, p: string) {
      if (p === 'then') return (ok: any, ko: any) => Promise.resolve(resolve()).then(ok, ko)
      if (p === 'maybeSingle' || p === 'single') return async () => { const r = resolve(); return { ...r, data: Array.isArray(r.data) ? r.data[0] ?? null : r.data } }
      return (...a: any[]) => { q.ops.push([p, ...a]); return proxy }
    },
  })
  return proxy
}
function wrap(v: unknown) {
  if (v && typeof v === 'object' && 'error' in (v as any) && Object.keys(v as any).length === 1) return { data: null, error: (v as any).error }
  return { data: v === undefined ? null : v, error: null }
}

/** Loads one Edge function; returns its request handler. */
export async function loadFunction(name: string, opts: { db: () => Db; calls: RpcCall[]; fetch?: typeof fetch }) {
  const file = path.join(FN, name, 'index.ts')
  const src = readFileSync(file, 'utf8')
  const ctx: Record<string, any> = {}
  for (const imp of importsOf(src)) {
    if (imp.from.startsWith('http')) continue
    const mod = await import(pathToFileURL(path.resolve(path.dirname(file), imp.from)).href)
    for (const [orig, local] of imp.names) {
      if (!(orig in mod)) throw new Error(`${name}: ${imp.from} has no export ${orig}`)
      const f = mod[orig]
      ctx[local] = process.env.CONTRACT_DEBUG && typeof f === 'function' && !/^[A-Z]/.test(orig) ? (...a: any[]) => { try { const r = f(...a); return r instanceof Promise ? r.catch((e: any) => { console.error(name, orig, e); throw e }) : r } catch (e) { console.error(name, orig, e); throw e } } : f
    }
  }
  const js = stripTypeScriptTypes(src.replace(/^import\s[^;]*;\s*$/gm, ''), { mode: 'strip' })
  let handler: ((r: Request) => Promise<Response>) | undefined
  const sdk = {
    auth: { getUser: async () => ({ data: { user: { id: ACTOR, email: 'owner@givemitz.test', email_confirmed_at: '2026-01-01T00:00:00Z' } }, error: null }) },
    rpc: async (rpcName: string, args: Record<string, any>) => {
      if (rpcName === 'gm_s46_actor_allowed') return { data: true, error: null }
      if (rpcName === 'gm_r62_rate_take') return { data: { allowed: true }, error: null }
      opts.calls.push({ fn: name, name: rpcName, args })
      return wrap(opts.db()(rpcName, args))
    },
    from: (table: string) => chain(name, table, opts.db(), opts.calls),
    storage: { from: () => ({ createSignedUploadUrl: async () => ({ data: { signedUrl: 'https://upload.test/x', token: 't' }, error: null }) }) },
  }
  runInNewContext(js, {
    ...ctx, Deno: { env: { get: (k: string) => env(k) || undefined }, serve: (h: any) => { handler = typeof h === 'function' ? h : h.fetch } },
    createClient: () => sdk, Request, Response, Headers, URL, URLSearchParams, TextEncoder, TextDecoder, AbortSignal, AbortController,
    atob, btoa, crypto: webcrypto, console, Uint8Array, ArrayBuffer, DataView, Date, Math, JSON, Promise, structuredClone, setTimeout, clearTimeout,
    fetch: opts.fetch ?? (async () => { throw new Error('Unexpected network call from ' + name) }),
  })
  if (!handler) throw new Error(name + ': Deno.serve was not called')
  return handler
}

/** A signed-looking access token: the functions only decode the claims (the SDK's getUser is what verifies it). */
export function accessToken(claims: Record<string, unknown> = {}) {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: ACTOR, role: 'authenticated', aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600, session_id: '00000000-0000-4000-8000-000000000002', aal: 'aal2', amr: [{ method: 'totp', timestamp: Math.floor(Date.now() / 1000) - 30 }], ...claims })}.sig`
}

/**
 * A fetch that routes https://<project>/functions/v1/<name> to that function's real handler, adding the Origin header a browser adds.
 * Records every action each function received with the status it answered.
 */
export async function edgeNetwork(names: string[], db: () => Db) {
  const calls: RpcCall[] = []
  const hits: Hit[] = []
  const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } })
  // The only outside services a function may call here: Turnstile (always says human) and the Make checkout bridge (returns a Grow link).
  const outside = async (url: string | URL, init: RequestInit = {}) => {
    if (String(url).startsWith('https://challenges.cloudflare.com/')) return json({ success: true, hostname: new URL(ORIGIN).hostname })
    if (String(url) === env('GIVEMITZ_MAKE_CHECKOUT_WEBHOOK')) { const b = JSON.parse(String(init.body)); return json({ order_id: b.order_id, link_id: '100200_tok3nTok3nTok3n', checkout_url: 'https://pay.grow.test/p/link_1' }) }
    if (new URL(String(url)).hostname === env('GIVEMITZ_R2_ACCOUNT_ID') + '.r2.cloudflarestorage.com' && (init.method ?? 'GET') === 'GET') return new Response(PROOF_PNG, { status: 200, headers: { 'content-type': 'image/png' } })
    throw new Error('Unexpected network call to ' + String(url))
  }
  const handlers: Record<string, (r: Request) => Promise<Response>> = {}
  for (const n of names) handlers[n] = await loadFunction(n, { db, calls, fetch: outside as any })
  const fetchImpl = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input instanceof Request ? input.url : input))
    const m = /^\/functions\/v1\/([a-z-]+)$/.exec(url.pathname)
    if (url.origin + '/' !== PROJECT || !m || !handlers[m[1]]) throw new Error('No route for ' + url.href)
    const headers = new Headers(init.headers)
    headers.set('origin', ORIGIN)
    const req = new Request(url, { method: init.method ?? 'GET', headers, body: init.body as any })
    let action = headers.get('x-proof-action') ?? headers.get('x-media-kind') ?? ''
    let op: string | null = null
    if (typeof init.body === 'string') { try { const b = JSON.parse(init.body); if (typeof b?.action === 'string') action = b.action; if (typeof b?.op === 'string') op = b.op } catch { /* not JSON */ } }
    const res = await handlers[m[1]](req)
    hits.push({ fn: m[1], action, op, status: res.status })
    return res
  }
  return { fetchImpl: fetchImpl as typeof fetch, calls, hits, handlers }
}
