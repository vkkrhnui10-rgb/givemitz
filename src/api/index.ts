import { demoAdapter } from './demoAdapter'
import type { GiveMitzApi } from './contracts'

/** Swap for the Supabase adapter when the backend exists. Screens import only `api`. */
export const api: GiveMitzApi = demoAdapter
export * from './contracts'
