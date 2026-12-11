/* Brand glyphs for the org tiles (flat, filled, same family as the hero tiles). */
import type { ReactNode } from 'react'

const svg = (c: ReactNode) => () => <svg viewBox="0 0 24 24" className="st-glyph" aria-hidden="true">{c}</svg>

export const Glyph = {
  flag: svg(<text x="12" y="19" textAnchor="middle" style={{ fontFamily: 'var(--font-logo)' }} fontSize="26" fill="currentColor">g</text>),
  cap: svg(<path fill="currentColor" d="M2.6 5.8c3-1.2 6.6-.9 9.4 1v12.9c-2.8-1.7-6.3-2-9.4-.8zM21.4 5.8c-3-1.2-6.6-.9-9.4 1v12.9c2.8-1.7 6.3-2 9.4-.8z" />),
  heart: svg(<><path fill="currentColor" transform="translate(6.6 .6) scale(.45)" d="M12 21s-7.5-4.6-9.6-9.3C.9 8.3 3 4.5 6.8 4.5c2.2 0 3.6 1.2 5.2 3 1.6-1.8 3-3 5.2-3 3.8 0 5.9 3.8 4.4 7.2C19.5 16.4 12 21 12 21z" /><path fill="currentColor" d="M1.8 12.8h3.2v8.6H1.8zM6.6 14.4l2.7-.9c1-.3 2-.1 2.8.5l.9.7h3.5c.9 0 1.5.7 1.3 1.5-.1.5-.5.9-1 1l3.4-.7c.9-.2 1.7.5 1.7 1.3 0 .6-.4 1.1-1 1.3l-6.6 2c-.9.3-1.8.2-2.6-.2l-3.1-1.5z" /></>),
  home: svg(<path fill="currentColor" d="M12 21s-7.5-4.6-9.6-9.3C.9 8.3 3 4.5 6.8 4.5c2.2 0 3.6 1.2 5.2 3 1.6-1.8 3-3 5.2-3 3.8 0 5.9 3.8 4.4 7.2C19.5 16.4 12 21 12 21z" />),
  people: svg(<path fill="currentColor" d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z" />),
  spark: svg(<><circle cx="5.5" cy="12" r="2.4" fill="currentColor" /><circle cx="12" cy="12" r="2.4" fill="currentColor" /><circle cx="18.5" cy="12" r="2.4" fill="currentColor" /></>),
}
