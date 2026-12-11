/**
 * Types for the vendored S47/S48 studio modules (src/vendor/gm/studio), only the surface the studio tab uses.
 * The modules are the backend's own source and are not edited here.
 */
declare module 'gm/integration/product-runtime.mjs' {
  interface WorkspaceApi {
    /** POST studio-editor (list/get/save/delete/brand-get/brand-save/history-list/history-get). The runtime blocks schema-2 saves and history unless accepted. */
    studioEditor(action: string, fields: Record<string, unknown>): Promise<any>
  }
}
declare module 'gm/studio/editor-model.mjs' {
  import type { FlyerDoc, StudioLayer } from '../../domain/studio'
  export const formats: Record<string, [number, number]>
  export function makeDocument(draft: { type: string; title: string; headline: string; metrics: unknown[] }, o?: { theme?: string; format?: string }): FlyerDoc
  /** Throws on anything the server would refuse; returns a deep copy. */
  export function validateDocument(d: unknown): FlyerDoc
  export function normalizeLayer(l: StudioLayer): StudioLayer
  export function switchTheme(d: FlyerDoc, theme: string): FlyerDoc
  export function factsFor(draft: { metrics: { value: string; label: string }[]; group_scoped?: boolean }): Record<string, string | boolean>
  export function hitTest(d: FlyerDoc, x: number, y: number): string | null
}
declare module 'gm/studio/editor-render.mjs' {
  import type { FlyerDoc } from '../../domain/studio'
  export function decodeImage(url: string | null): Promise<HTMLImageElement | null>
  /** PNG/JPEG/WebP up to 10MB, re-encoded to a WebP data URI (EXIF dropped), max side `max`. */
  export function importImage(file: File, max?: number): Promise<string>
  export function paintEditor(canvas: HTMLCanvasElement, d: FlyerDoc, facts: Record<string, unknown>, o?: { font?: string; numberFont?: string; background?: HTMLImageElement | null; logo?: HTMLImageElement | null; previewScale?: number }): void
  export function renderEditor(canvas: HTMLCanvasElement, d: FlyerDoc, facts: Record<string, unknown>, o?: { font?: string; numberFont?: string }): Promise<Blob>
}
declare module 'gm/studio/brand-model.mjs' {
  import type { FlyerDoc } from '../../domain/studio'
  export function applyBrand(d: FlyerDoc, brand: unknown, o?: { resetLayout?: boolean }): FlyerDoc
  export function validateBrand(b: unknown): any
  export function validateBrandState(s: unknown): { version: number; can_edit: boolean; brand: any }
  export function textColor(bg: string): string
  export function contrast(a: string, b: string): number
}
declare module 'gm/studio/render.mjs' {
  export const themes: Record<string, { bg: string; accent: string; fg: string; layout: string }>
}
declare module 'gm/studio/pro-model.mjs' {
  import type { FlyerDoc, ProDoc, ProLayer } from '../../domain/studio'
  export function validatePro(d: unknown): ProDoc
  export function upgradeLegacy(base: FlyerDoc): ProDoc
  export function resolveColor(v: string, p: { bg: string; accent: string }): string
  export function hitTestPro(d: ProDoc, x: number, y: number): string | null
  export function snapPosition(d: ProDoc, id: string, x: number, y: number, threshold?: number): { x: number; y: number; guides: { x: number[]; y: number[] } }
  export function sizeEstimate(d: ProDoc): { bytes: number; imageBytes: number; remaining: number; maxAsset: number; maxAssets: number; assetCount: number }
  export function textFor(d: ProDoc, facts: Record<string, unknown>, l: ProLayer): string
  export const PRO_LIMIT: number
  export const ASSET_MAX: number
}
declare module 'gm/studio/font-registry.mjs' {
  export function validateFontAsset(entry: unknown, origin: string): { url: URL; sha256: string; family: string }
}
