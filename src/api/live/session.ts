/**
 * The ONE auth/session source for the live product (Supabase Auth of the same project).
 * Only the auth client is shipped (no table/RPC/storage client in the browser).
 * All product calls go through the R14+ runtime with a token read from this cache.
 */
import { AuthClient, type Session } from '@supabase/auth-js'
import type { LiveConfig } from '../../config/live'

export interface VerifiedSession { userId: string; sessionId: string; accessToken: string; email: string; emailVerified: boolean; name: string }

/** session_id claim of the access token. Not a security check: the server verifies the JWT. */
export function jwtSessionId(token: string): string | null {
  try {
    const part = token.split('.')[1]
    if (!part) return null
    const json = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=')))
    return typeof json.session_id === 'string' && /^[0-9a-f-]{36}$/i.test(json.session_id) ? json.session_id.toLowerCase() : null
  } catch { return null }
}

export function toVerified(s: Session | null): VerifiedSession | null {
  if (!s?.access_token || !s.user?.id) return null
  const sessionId = jwtSessionId(s.access_token)
  if (!sessionId) return null
  const meta = (s.user.user_metadata ?? {}) as Record<string, unknown>
  const name = typeof meta.full_name === 'string' ? meta.full_name : typeof meta.name === 'string' ? meta.name : (s.user.email ?? '').split('@')[0]
  return { userId: s.user.id.toLowerCase(), sessionId, accessToken: s.access_token, email: s.user.email ?? '', emailVerified: !!s.user.email_confirmed_at, name }
}

export function createSession(cfg: LiveConfig, onChange: (s: VerifiedSession | null) => void) {
  const auth = new AuthClient({
    url: new URL('/auth/v1', cfg.projectUrl).href,
    headers: { apikey: cfg.publishableKey, 'x-client-info': 'givemitz-web' },
    persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce', storageKey: 'gm-live-auth',
  })
  const client = { auth }
  let last: string | null = null, recovery = false
  client.auth.onAuthStateChange((e, s) => {
    if (e === 'PASSWORD_RECOVERY') recovery = true
    const v = toVerified(s)
    const key = v ? `${v.userId}:${v.sessionId}` : null
    // Token refresh inside the same session is not a change; a new user/session is.
    if (key !== last) { last = key; onChange(v) }
  })
  return {
    /** Local auth cache; supabase-js refreshes an expired token itself. Never logs the token. */
    async read(): Promise<VerifiedSession | null> { const { data } = await client.auth.getSession(); return toVerified(data.session) },
    async signInWithGoogle(returnHash = '#/campaigns') {
      const redirectTo = `${location.origin}${location.pathname}${returnHash}`
      const { error } = await client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } })
      if (error) throw error
    },
    async signInWithPassword(email: string, password: string) {
      const { data, error } = await client.auth.signInWithPassword({ email, password })
      if (error) throw error
      return toVerified(data.session)
    },
    async signUp(email: string, password: string, returnHash = '#/start') {
      const emailRedirectTo = `${location.origin}${location.pathname}${returnHash}`
      const { data, error } = await client.auth.signUp({ email, password, options: { emailRedirectTo } })
      if (error) throw error
      return toVerified(data.session)
    },
    /** Mails a link back to #/reset. The answer is the same whether or not the address has an account. */
    async requestReset(email: string) { const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}${location.pathname}#/reset` }); if (error) throw error },
    /** true only after a recovery link was opened here: an ordinary signed-in browser cannot change the password without the mail. */
    async recovering() { return !!toVerified((await client.auth.getSession()).data.session) && recovery },
    async setPassword(password: string) { if (!recovery) throw new Error('RESET_LINK'); const { error } = await client.auth.updateUser({ password }); if (error) throw error; recovery = false },
    async signOut() { await client.auth.signOut({ scope: 'local' }) },
    /** Operator MFA (TOTP). The QR and secret are shown once to the operator and never logged or stored by the app. */
    mfa: {
      async level() { const { data, error } = await client.auth.mfa.getAuthenticatorAssuranceLevel(); if (error) throw error; return { current: data.currentLevel, next: data.nextLevel } },
      async verifiedTotp() { const { data, error } = await client.auth.mfa.listFactors(); if (error) throw error; return (data.totp ?? []).map((f) => f.id) },
      async enroll() {
        const { data: list } = await client.auth.mfa.listFactors()
        // A stale unverified TOTP factor blocks a new enrolment with the same name; remove only unverified ones.
        for (const f of list?.all ?? []) if (f.factor_type === 'totp' && f.status === 'unverified') await client.auth.mfa.unenroll({ factorId: f.id })
        const { data, error } = await client.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'GiveMitz Control' })
        if (error) throw error
        return { factorId: data.id, qrSvg: data.totp.qr_code, secret: data.totp.secret }
      },
      async verify(factorId: string, code: string) { const { error } = await client.auth.mfa.challengeAndVerify({ factorId, code }); if (error) throw error },
    },
    // ---- ws-mcp: OAuth 2.1 server consent (Supabase Auth) for the Claude connector. The app never sees a client secret or a code
    // it keeps: approve/deny return the client's redirect URL, which the consent page follows only after checking it.
    oauth: {
      async details(authorizationId: string) { const { data, error } = await client.auth.oauth.getAuthorizationDetails(authorizationId); if (error) throw error; return data },
      async approve(authorizationId: string) { const { data, error } = await client.auth.oauth.approveAuthorization(authorizationId, { skipBrowserRedirect: true }); if (error) throw error; return data.redirect_url },
      async deny(authorizationId: string) { const { data, error } = await client.auth.oauth.denyAuthorization(authorizationId, { skipBrowserRedirect: true }); if (error) throw error; return data.redirect_url },
      async grants() { const { data, error } = await client.auth.oauth.listGrants(); if (error) throw error; return data },
      async revoke(clientId: string) { const { error } = await client.auth.oauth.revokeGrant({ clientId }); if (error) throw error },
    },
  }
}
export type LiveSession = ReturnType<typeof createSession>
