import type { Declaration, Plugin } from 'postcss'
/**
 * The accessibility menu makes text bigger without zooming the page: every size written in the stylesheets is multiplied by
 * --ax-text (1 unless a visitor changed it; src/features/a11y). Sizes that follow their parent (em, %, inherit) grow by themselves.
 */
export const textScale = (): Plugin => ({
  postcssPlugin: 'gm-text-scale',
  Declaration(d: Declaration) {
    if (d.prop !== 'font-size' && d.prop !== 'line-height') return
    const v = d.value
    if (v.includes('--ax-') || /inherit|initial|unset|%/.test(v) || /(^|[^r])em\b/.test(v)) return
    // a bare line-height (1.5) follows the text; one in pixels has to grow with it
    if (d.prop === 'line-height' ? !/^[\d.]+px$/.test(v) : !/px|rem|vw|cqi|cqw|vh|vmin|var\(/.test(v)) return
    // what is already large (headings, big numbers) grows less, so the page keeps its shape
    const big = Math.max(0, ...[...v.matchAll(/([\d.]+)px/g)].map((m) => Number(m[1]))) >= 27 || /--fs-(h1|h2|display|hero|title)/.test(v)
    d.value = `calc(${v} * var(${big ? '--ax-big' : '--ax-text'}, 1))`
  },
})
textScale.postcss = true
