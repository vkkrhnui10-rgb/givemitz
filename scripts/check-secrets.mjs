#!/usr/bin/env node
/**
 * Secret scan (finish 3, part ד; no dependency). Reads every file git tracks (or the paths given) and fails (exit 1) on anything that
 * looks like a real secret: Supabase secret keys, a JWT whose role is service_role/supabase_admin, private keys, cloud and payment
 * keys, tokens of GitHub/Slack/Google, and connection strings with a password. Public values pass: sb_publishable_ keys, anon JWTs,
 * project URLs. Prints file:line and the kind only, never the value.
 * Usage: node scripts/check-secrets.mjs [paths...]
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, statSync } from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const RULES = [
  ['Supabase secret key', /\bsb_secret_[A-Za-z0-9_-]{16,}/],
  ['private key', /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----/],
  ['AWS access key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{20,}/],
  ['Stripe live key', /\b(?:sk|rk)_live_[A-Za-z0-9]{20,}/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['Anthropic/OpenAI key', /\bsk-(?:ant-[A-Za-z0-9_-]{20,}|proj-[A-Za-z0-9_-]{20,}|[A-Za-z0-9]{40,})\b/],
  ['connection string with a password', /\b(?:postgres(?:ql)?|mysql|redis|mongodb(?:\+srv)?):\/\/[^:\s/'"@]+:[^@\s'"]{6,}@(?!localhost\b|127\.0\.0\.1\b|postgres\b)[^\s'"]+/],
  ['secret assignment', /\b(?:SUPABASE_SERVICE_ROLE_KEY|SERVICE_ROLE_KEY|GROW_API_KEY|R2_SECRET_ACCESS_KEY|CLOUDFLARE_API_TOKEN|JOB_SECRET|WEBHOOK_SECRET)\s*[=:]\s*['"]?[A-Za-z0-9_\-./+]{24,}/],
]
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.(eyJ[A-Za-z0-9_-]{8,})\.[A-Za-z0-9_-]{16,}/g
function jwtRole(payload) { try { return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')).role } catch { return undefined } }

const files = process.argv.length > 2 ? process.argv.slice(2) : execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean)
const found = []
for (const rel of files) {
  const p = path.resolve(ROOT, rel)
  let st; try { st = statSync(p) } catch { continue }
  if (!st.isFile() || st.size > 5_000_000) continue
  const buf = readFileSync(p)
  if (buf.subarray(0, 8000).includes(0)) continue // binary
  const lines = buf.toString('utf8').split('\n')
  lines.forEach((l, i) => {
    for (const [kind, re] of RULES) if (re.test(l)) found.push(`${path.relative(ROOT, p)}:${i + 1}: ${kind}`)
    for (const m of l.matchAll(JWT)) { const role = jwtRole(m[1]); if (role === 'service_role' || role === 'supabase_admin') found.push(`${path.relative(ROOT, p)}:${i + 1}: JWT with role ${role}`) }
  })
}
if (found.length) { for (const f of found) console.log(f); console.log(`נמצאו ${found.length} סודות אפשריים. הסירו אותם מהקוד והחליפו אותם (rotate).`); process.exit(1) }
console.log(`secrets: OK (${files.length} files, 0 findings)`)
