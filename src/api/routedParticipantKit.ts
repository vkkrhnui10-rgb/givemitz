/**
 * ws-participant: the participant kit for the routed (live build) entry point. Every call waits for the lazily loaded
 * live adapter; when it has no kit (older adapter) the call is "not connected", never a success.
 */
import type { ParticipantKitApi } from './participantKit'
import { UnavailableError } from './contracts'

export function routedParticipantKit(ready: Promise<{ participantKit?: ParticipantKitApi }>, accepted: { privateProof: boolean }): ParticipantKitApi {
  const k = async () => { const x = (await ready).participantKit; if (!x) throw new UnavailableError('MODULE_NOT_CONNECTED'); return x }
  const kit: ParticipantKitApi = {
    mode: 'live',
    rulesRead: async (c) => (await k()).rulesRead(c),
    rulesSave: async (c, t, r, v) => (await k()).rulesSave(c, t, r, v),
    rulesMine: async (c, p) => (await k()).rulesMine(c, p),
    standing: async (c, p) => (await k()).standing(c, p),
  }
  if (accepted.privateProof) {
    const need = async <K extends 'proofView' | 'proofPolicy' | 'proofSetPolicy'>(name: K) => { const f = (await k())[name]; if (!f) throw new UnavailableError('MODULE_NOT_CONNECTED'); return f as NonNullable<ParticipantKitApi[K]> }
    kit.proofView = async (c, r) => (await need('proofView'))(c, r)
    kit.proofPolicy = async (c) => (await need('proofPolicy'))(c)
    kit.proofSetPolicy = async (c, on, v) => (await need('proofSetPolicy'))(c, on, v)
  }
  return kit
}
