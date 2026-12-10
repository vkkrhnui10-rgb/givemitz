import { themes } from 'gm/studio/render.mjs'
import type { StudioTheme } from '../../../domain/studio'

/** The server's own theme colours (same source the documents are validated against). */
export const THEME_SWATCH = themes as Record<StudioTheme, { bg: string; accent: string; fg: string; layout: string }>
