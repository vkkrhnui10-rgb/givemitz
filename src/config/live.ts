/**
 * Deployment configuration for the live product. Public values only: project URL, publishable key,
 * Turnstile SITE key and the approved public origin. Never a secret, service role or API key.
 * When any required value is missing the app runs as the clearly-marked demo, never a half-live mix.
 */
const env = import.meta.env as Record<string, string | undefined>

export interface LiveConfig {
  projectUrl: string
  publishableKey: string
  /** Cloudflare Turnstile site key (public). Without it, joining a live campaign is unavailable. */
  turnstileSiteKey: string | null
  /** Approved public origin for share links/QR, e.g. https://givemitz.co.il. Never guessed from location. */
  publicOrigin: string | null
  /** Server features accepted for THIS deployment (set at build time after acceptance, never by a user). */
  accepted?: { /** R102 applied + campaign-api deployed */ accountDeletion?: boolean; /** platform emergency switch (R122 applied). */ emergency?: boolean; /** Google sign-in is switched on in this Supabase project; without it the button only leads to an error page. */ googleLogin?: boolean; /** studio-editor schema-2 saves (needs GIVEMITZ_R4_STUDIO_V2_SAVE_ENABLED on the server first). */ studioPro?: boolean; autoApproval?: boolean; publicMedia?: boolean; results?: boolean; /** hosted checkout (Grow page via Make). Set only after a sandbox payment was accepted end to end. */ billing?: boolean; /** participant photo proof (campaign-proof Edge function). Set only after it is deployed and accepted. */ privateProof?: boolean; /** studio-editor version history (R53 applied + GIVEMITZ_R28_STUDIO_HISTORY_ENABLED on the server first). */ studioHistory?: boolean; /** owner reward-shop screen (campaign-workspace shop-*; R54 applied + GIVEMITZ_R30_REWARD_SHOP_ENABLED on the server first). */ rewardShop?: boolean; /** surprise boxes (R56 applied + campaign-api with the box routes deployed). ws-boxes */ surpriseBoxes?: boolean; /** R57 generator plan/templates/duplication (candidate applied + accepted). */ generator?: boolean; /** ws-participant: advanced tasks (R59 applied + campaign-api redeployed first). */ missionRules?: boolean; /** ws-commerce: purchase history, service requests, coupons (R60 applied + commerce-api deployed + GIVEMITZ_R60_COMMERCE_ENABLED). */ commerce?: boolean; /** ws-commerce: platform admin console (R60 applied + platform-admin deployed + GIVEMITZ_R60_ADMIN_ENABLED). */ adminConsole?: boolean; /** ws-schools: teacher marking, roster import, class claim (R63 applied + campaign-api redeployed). */ schools?: boolean; /** ws-city: city campaigns (R67 applied + campaign-api redeployed + publisher GIVEMITZ_CITY_SNAPSHOTS_ENABLED=1). */ city?: boolean; /** GiveMitz Live quizzes (R72 applied + campaign-api redeployed). */ quizLive?: boolean; /** tehillim, daily wheel, raffle tickets view (R73/R74/R75 applied + campaign-api redeployed). */ extras?: boolean; /** real daily/final raffle draws and the operator approval (R27/R29/R36/R79 applied, campaign-workspace redeployed, GIVEMITZ_ENABLE_RAFFLE_DRAWS + R29/R36 flags). */ raffleDraws?: boolean; /** R82: operator read-only campaign view + raffles waiting for approval (R82 applied + campaign-workspace redeployed). */ operatorView?: boolean }
}

function validUrl(u: string | undefined) {
  if (!u) return null
  try {
    const x = new URL(u)
    return x.protocol === 'https:' && x.hostname.endsWith('.supabase.co') && !x.port && !x.username && !x.password && x.pathname === '/' && !x.search && !x.hash ? x.origin + '/' : null
  } catch { return null }
}
function validOrigin(u: string | undefined) {
  if (!u) return null
  try { const x = new URL(u); return x.protocol === 'https:' && x.pathname === '/' && !x.search && !x.hash ? x.origin : null } catch { return null }
}

/**
 * Build facts: VITE_GM_ACCEPTED (set in the host's build settings) plus VITE_GM_ACCEPTED_EXTRA (versioned in the
 * repo's .env.<mode>, so a test deployment can open modules without a dashboard step). Union of both, trimmed.
 */
export function acceptedSet(e: Record<string, string | undefined>): Set<string> {
  return new Set(`${e.VITE_GM_ACCEPTED ?? ''},${e.VITE_GM_ACCEPTED_EXTRA ?? ''}`.split(',').map((x) => x.trim()).filter(Boolean))
}

export function readLiveConfig(e: Record<string, string | undefined> = env): LiveConfig | null {
  const projectUrl = validUrl(e.VITE_GM_SUPABASE_URL)
  const publishableKey = e.VITE_GM_PUBLISHABLE_KEY?.startsWith('sb_publishable_') ? e.VITE_GM_PUBLISHABLE_KEY : null
  if (!projectUrl || !publishableKey) return null
  const site = e.VITE_GM_TURNSTILE_SITE_KEY?.trim()
  const accepted = acceptedSet(e)
  return { projectUrl, publishableKey, turnstileSiteKey: site && /^[0-9A-Za-z_-]{10,100}$/.test(site) ? site : null, publicOrigin: validOrigin(e.VITE_GM_PUBLIC_ORIGIN), accepted: { studioPro: accepted.has('studio-pro'), autoApproval: accepted.has('auto-approval'), publicMedia: accepted.has('public-media'), results: accepted.has('results'), billing: accepted.has('billing'), privateProof: accepted.has('private-proof'), studioHistory: accepted.has('studio-history'), rewardShop: accepted.has('reward-shop'), surpriseBoxes: accepted.has('surprise-boxes'), generator: accepted.has('generator'), missionRules: accepted.has('mission-rules'), commerce: accepted.has('commerce'), adminConsole: accepted.has('admin-console'), schools: accepted.has('schools'), city: accepted.has('city'), quizLive: accepted.has('quiz-live'), extras: accepted.has('extras'), raffleDraws: accepted.has('raffle-draws'), operatorView: accepted.has('operator-view'), accountDeletion: accepted.has('account-deletion'), emergency: accepted.has('emergency'), googleLogin: accepted.has('google-login') } }
}

export const LIVE = readLiveConfig()

/** Google sign-in: always in the demo; on a real site only once it is switched on there (`google-login` in VITE_GM_ACCEPTED). */
export const GOOGLE = !LIVE || !!LIVE.accepted?.googleLogin
/** Uploading a cover picture and a logo: open only where the picture storage is connected, so the pages do not promise it before. */
export const MEDIA = !LIVE || !!LIVE.accepted?.publicMedia
