// ws-infra (package 4): keeps demo-only implementations out of the entry chunk. Each listed method is an async
// stand-in that loads the real module on first use (one dynamic import, then cached by the browser's module map).
// Only for APIs whose listed methods all return Promises; synchronous members are passed in `sync`.
export function lazyApi<T extends object>(load: () => Promise<T>, methods: readonly (keyof T)[], sync: Partial<T> = {}): T {
  let p: Promise<T> | null = null
  const get = () => (p ??= load().catch((e) => { p = null; throw e }))
  const out: Record<string, unknown> = { ...sync }
  for (const k of methods) out[k as string] = async (...a: unknown[]) => { const m = await get(); return (m[k] as unknown as (...x: unknown[]) => unknown).apply(m, a) }
  return out as T
}
