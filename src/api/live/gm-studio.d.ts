/**
 * Types for the vendored S47/S48 studio modules (src/vendor/gm/studio), only the surface the studio tab uses.
 * The modules are the backend's own source and are not edited here.
 */
declare module 'gm/integration/product-runtime.mjs' {
  interface WorkspaceApi {
    /** POST studio-editor (list/get/save/delete/brand-get). The runtime blocks schema-2 saves unless accepted. */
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
