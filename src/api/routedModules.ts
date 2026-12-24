/**
 * The modules API for the routed (live build) entry point in src/api/index.ts: every call waits for the lazily
 * loaded live adapter. `quizAnswered` is synchronous and reads device storage only, so it does not wait.
 * Demo campaigns never reach this: modulesFor() sends them to the demo store. The owner reward-shop calls (D5) are
 * passed through too; they fail with MODULE_NOT_CONNECTED when the loaded adapter has none.
 */
import type { ModulesApi } from './modules'
import { ownerShopOf, type OwnerShopApi } from './ownerShop'
import { readQuizDone } from './moduleKeys'
import { UnavailableError } from './contracts'
import { safeLocal } from '../lib/safeStorage'

export function routedModules(ready: Promise<{ modules?: ModulesApi }>, local: () => Storage = safeLocal): ModulesApi & OwnerShopApi {
  const m = async () => { const x = (await ready).modules; if (!x) throw new UnavailableError('MODULE_NOT_CONNECTED'); return x }
  const shop = async () => { const x = ownerShopOf(await m()); if (!x) throw new UnavailableError('MODULE_NOT_CONNECTED'); return x }
  return {
    mode: 'live',
    setDailyChallenge: async (c, on) => (await m()).setDailyChallenge(c, on),
    flashWindow: async (c, t, w) => (await m()).flashWindow(c, t, w),
    quizRead: async (c, t) => (await m()).quizRead(c, t),
    quizSave: async (c, t, v) => (await m()).quizSave(c, t, v),
    quizClear: async (c, t, v) => (await m()).quizClear(c, t, v),
    answerQuiz: async (c, p, t, a) => (await m()).answerQuiz(c, p, t, a),
    quizAnswered: (c, p, t) => readQuizDone(local(), c, p, t),
    shopView: async (c, p) => { const x = await m(); if (!x.shopView) throw new UnavailableError('MODULE_NOT_CONNECTED'); return x.shopView(c, p) },
    shopBuy: async (c, p, i) => { const x = await m(); if (!x.shopBuy) throw new UnavailableError('MODULE_NOT_CONNECTED'); return x.shopBuy(c, p, i) },
    shopCatalog: async (c) => (await shop()).shopCatalog(c),
    shopToggle: async (c, on, v) => (await shop()).shopToggle(c, on, v),
    shopSaveItem: async (c, i) => (await shop()).shopSaveItem(c, i),
    shopOrders: async (c, a) => (await shop()).shopOrders(c, a),
    shopResolve: async (c, o, st) => (await shop()).shopResolve(c, o, st),
  }
}
