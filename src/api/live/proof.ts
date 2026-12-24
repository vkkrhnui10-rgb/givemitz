/**
 * Participant photo proof (D6) over the campaign-proof Edge function (backend/unified/supabase/functions/campaign-proof).
 * The function does reserve → upload → verify → commit in ONE `upload` call; the report that follows carries the SAME
 * request id as its client_request_id and the DB trigger (gm_proof_attach) attaches the proof atomically, or refuses a
 * REQUIRED task without one. So the order is: prepare (re-encode to PNG ≤2 MB in the browser) → upload → submit.
 *
 * Gate: never in the demo, and in a live build only when the deployment accepted it (VITE_GM_ACCEPTED has
 * 'private-proof'). campaign-proof is not deployed on staging yet, so every current build keeps this OFF and no photo
 * control appears. The proof is private: nothing about it (path, hash, id, state) is ever shown publicly.
 */
import { createPrivateProofClient } from 'gm/integration/private-proof-client.mjs'
import { compressImage, PROOF_PNG, DEMO_JPEG, blobToDataUrl } from '../../lib/imageCompress'
import { demoProofs } from '../demoParticipantKit'
import { LIVE, type LiveConfig } from '../../config/live'
import { ForbiddenError, RejectedError, UnavailableError, UncertainError } from '../contracts'
import { findProfile } from './credentials'
import { safeLocal } from '../../lib/safeStorage'

export interface ProofApi {
  /** Re-encode a picked photo (PNG/JPEG/WebP, ≤12 MB) to a PNG of at most 2 MB. Metadata (EXIF, location) is dropped. */
  prepare(file: Blob): Promise<Blob>
  /** Upload the proof for the report whose client_request_id will be `requestId`. Safe to retry with the same id. */
  upload(o: { campaignId: string; profileId: string; missionId: string; requestId: string; image: Blob }): Promise<void>
}

export interface ProofDeps {
  cfg?: LiveConfig | null
  fetchImpl?: typeof fetch
  local?: Storage
  /** test seam: the vendored re-encoder needs a real canvas */
  prepareImpl?: (file: Blob) => Promise<Blob>
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/** Whether this deployment may show the photo flow at all. */
export const proofAccepted = (cfg: LiveConfig | null | undefined = LIVE) => !!cfg && cfg.accepted?.privateProof === true

/** The proof API for a campaign, or null (demo, not accepted, no live config): then no photo control is shown. */
export function proofApiFor(c: { demo?: boolean } | null | undefined, deps: ProofDeps = {}): ProofApi | null {
  const cfg = deps.cfg === undefined ? LIVE : deps.cfg
  if (!c || c.demo || !cfg || !proofAccepted(cfg)) return null
  const local = deps.local ?? safeLocal()
  const client = createPrivateProofClient({ supabaseUrl: cfg.projectUrl, publishableKey: cfg.publishableKey, getAccessToken: async () => null, fetchImpl: deps.fetchImpl ?? fetch.bind(globalThis) })
  // ws-participant: our own canvas compression (≤1600px, ≤2 MP, PNG ≤2 MB, no EXIF/location), same limits as the server.
  const prepare = deps.prepareImpl ?? ((f: Blob) => compressImage(f, PROOF_PNG))
  return {
    async prepare(file) {
      try { return await prepare(file) } catch (e) { throw proofError(e) }
    },
    async upload({ campaignId, profileId, missionId, requestId, image }) {
      if (![campaignId, profileId, missionId, requestId].every((x) => UUID.test(x))) throw new RejectedError('INVALID_ID')
      const p = findProfile(campaignId, profileId, local)
      if (!p) throw new ForbiddenError()
      if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new UncertainError('OFFLINE')
      try {
        await client.upload({ campaignId: campaignId.toLowerCase(), runId: p.runId, missionId: missionId.toLowerCase(), profileId: p.profileId, deviceToken: p.deviceToken, requestId: requestId.toLowerCase(), file: image })
      } catch (e) { throw proofError(e) }
    },
  }
}

/**
 * ws-participant: DEMO photo proof. The same steps as live (compress → upload with the report's own id → report), but the
 * photo is a small JPEG kept in this browser only and shown to the demo organiser. Labelled demo by the page.
 */
export function demoProofApi(campaignId: string, deps: { prepareImpl?: (f: Blob) => Promise<Blob> } = {}): ProofApi {
  const prepare = deps.prepareImpl ?? ((f: Blob) => compressImage(f, DEMO_JPEG))
  return {
    async prepare(file) { try { return await prepare(file) } catch (e) { throw proofError(e) } },
    async upload({ requestId, image }) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new UncertainError('OFFLINE')
      demoProofs.put(campaignId, requestId, await blobToDataUrl(image))
    },
  }
}

/** ws-participant: the photo API for a campaign (demo store for the demo, live only where accepted). */
export const proofFor = (c: { id: string; demo?: boolean } | null | undefined, deps: ProofDeps = {}): ProofApi | null => (c?.demo ? demoProofApi(c.id, { prepareImpl: deps.prepareImpl }) : proofApiFor(c, deps))

function proofError(e: unknown): Error {
  if (e instanceof UncertainError || e instanceof RejectedError || e instanceof ForbiddenError || e instanceof UnavailableError) return e
  const m = (e as Error)?.message ?? ''
  if (m === 'INVALID_IMAGE') return new RejectedError('INVALID_IMAGE')
  if (m === 'REQUEST_TOO_LARGE') return new RejectedError('IMAGE_TOO_LARGE')
  if (m === 'FORBIDDEN' || m === 'UNAUTHENTICATED') return new ForbiddenError()
  if (m === 'LIMIT_OR_CONFLICT') return new RejectedError('CONFLICT')
  if (m === 'INVALID_INPUT') return new RejectedError('INVALID_INPUT')
  if (m === 'PROOF_NOT_CONFIGURED') return new UnavailableError('MODULE_NOT_CONNECTED')
  // network failure, timeout, 5xx or an acknowledgement we cannot trust: the upload may or may not have landed
  return new UncertainError('PROOF_UPLOAD_UNCONFIRMED')
}

/** Hebrew text for the photo step's errors (no proof detail, ever). */
export function proofErrorText(e: unknown): string {
  if (e instanceof RejectedError) {
    if (e.code === 'INVALID_IMAGE') return 'אי אפשר להשתמש בקובץ הזה. בחרו תמונה (PNG, JPEG או WebP) עד 12MB.'
    if (e.code === 'IMAGE_TOO_LARGE') return 'התמונה גדולה מדי. נסו תמונה אחרת או צלמו שוב.'
    if (e.code === 'CONFLICT') return 'כבר נשלחה תמונה לדיווח הזה, או שהגעתם למגבלה. נסו שוב מאוחר יותר.'
  }
  if (e instanceof ForbiddenError) return 'הפרופיל במכשיר הזה לא מחובר לקמפיין. נסו להיכנס מחדש.'
  if (e instanceof UnavailableError) return 'שליחת תמונות עוד לא פתוחה בקמפיין הזה.'
  if (e instanceof UncertainError && e.code === 'OFFLINE') return 'אין חיבור לאינטרנט. שום דבר לא נשלח, והתמונה נשארת כאן. ננסה שוב לבד כשהחיבור יחזור.'
  if (e instanceof UncertainError) return 'לא בטוח שהתמונה הגיעה. אפשר לנסות שוב, באותה תמונה, בלי לשלוח פעמיים.'
  return 'לא הצלחנו לשלוח את התמונה. נסו שוב.'
}
