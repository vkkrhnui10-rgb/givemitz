/**
 * ws-shop: original drawn prize illustrations, one per category (R65 keys), used when the organiser did not upload a
 * picture. Flat shapes in the GiveMitz palette (tokens only), decorative: the prize name is always next to it as text.
 * No stock photos, no third-party artwork.
 */
import type { CSSProperties, ReactElement } from 'react'
import type { ShopCategory } from '../../api/shopCategories'

const f = (fill: string): CSSProperties => ({ fill })
const s = (stroke: string, w = 4): CSSProperties => ({ fill: 'none', stroke, strokeWidth: w, strokeLinecap: 'round', strokeLinejoin: 'round' })

/** Sprinkles around the object: a few dots and a star, the "festive" part of every tile. */
function Sprinkles({ c1, c2 }: { c1: string; c2: string }) {
  return (
    <g>
      <circle cx="22" cy="24" r="4" style={f(c1)} />
      <circle cx="140" cy="30" r="3" style={f(c2)} />
      <circle cx="132" cy="98" r="4.5" style={f(c1)} />
      <rect x="24" y="88" width="9" height="4" rx="2" transform="rotate(-30 28 90)" style={f(c2)} />
      <rect x="118" y="14" width="9" height="4" rx="2" transform="rotate(25 122 16)" style={f(c1)} />
      <path d="M36 52l2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5-3.6-3.5 5-.7z" style={f(c2)} />
    </g>
  )
}

const ART: Record<ShopCategory, { bg: string; draw: () => ReactElement }> = {
  treat: {
    bg: 'var(--coral-soft)',
    draw: () => (
      <g>
        <Sprinkles c1="var(--sun)" c2="var(--spark)" />
        <path d="M66 62h28l-14 44z" style={f('#e8a64a')} />
        <path d="M70 70l18 10M73 82l12 7M68 64l24 14" style={s('rgb(var(--white-rgb) / .55)', 2.5)} />
        <circle cx="70" cy="56" r="15" style={f('var(--coral)')} />
        <circle cx="90" cy="56" r="15" style={f('var(--spark-bright)')} />
        <circle cx="80" cy="42" r="15" style={f('var(--white)')} />
        <circle cx="86" cy="27" r="5" style={f('var(--coral-ink)')} />
        <path d="M86 22c2-6 7-8 10-8" style={s('var(--ok-deep)', 2.5)} />
      </g>
    ),
  },
  game: {
    bg: 'var(--sky-soft)',
    draw: () => (
      <g>
        <Sprinkles c1="var(--coral)" c2="var(--sun)" />
        <rect x="44" y="44" width="40" height="40" rx="9" transform="rotate(-14 64 64)" style={f('var(--white)')} />
        <rect x="44" y="44" width="40" height="40" rx="9" transform="rotate(-14 64 64)" style={s('var(--sky)', 3)} />
        <g style={f('var(--ink)')}><circle cx="55" cy="56" r="3.6" /><circle cx="64" cy="64" r="3.6" /><circle cx="73" cy="72" r="3.6" /></g>
        <rect x="80" y="40" width="38" height="38" rx="9" transform="rotate(12 99 59)" style={f('var(--sky)')} />
        <g style={f('var(--white)')}><circle cx="92" cy="49" r="3.4" /><circle cx="107" cy="52" r="3.4" /><circle cx="90" cy="65" r="3.4" /><circle cx="105" cy="68" r="3.4" /></g>
      </g>
    ),
  },
  book: {
    bg: 'var(--spark-soft)',
    draw: () => (
      <g>
        <Sprinkles c1="var(--sun)" c2="var(--coral)" />
        <path d="M80 44c-10-7-24-9-36-6v50c12-3 26-1 36 6z" style={f('var(--white)')} />
        <path d="M80 44c10-7 24-9 36-6v50c-12-3-26-1-36 6z" style={f('var(--white)')} />
        <path d="M80 44c-10-7-24-9-36-6v50c12-3 26-1 36 6 10-7 24-9 36-6V38c-12-3-26-1-36 6z" style={s('var(--spark-deep)', 3)} />
        <path d="M80 44v50" style={s('var(--spark-deep)', 3)} />
        <path d="M52 52c7-1 13 0 20 3M52 62c7-1 13 0 20 3M88 55c7-3 13-4 20-3M88 65c7-3 13-4 20-3" style={s('var(--spark)', 2.5)} />
        <path d="M100 34v18l5-4 5 4V34z" style={f('var(--coral)')} />
      </g>
    ),
  },
  gear: {
    bg: 'var(--sun-soft)',
    draw: () => (
      <g>
        <Sprinkles c1="var(--spark)" c2="var(--coral)" />
        <rect x="68" y="22" width="24" height="12" rx="4" style={f('var(--ink)')} />
        <rect x="72" y="32" width="16" height="8" style={f('var(--ink-3)')} />
        <path d="M66 44c0-4 4-6 14-6s14 2 14 6v52c0 6-4 9-14 9s-14-3-14-9z" style={f('var(--spark)')} />
        <rect x="66" y="58" width="28" height="22" style={f('var(--white)')} />
        <path d="M74 69l4 4 8-9" style={s('var(--spark-deep)', 3)} />
        <path d="M71 48v6" style={s('rgb(var(--white-rgb) / .6)', 3)} />
      </g>
    ),
  },
  experience: {
    bg: 'var(--ink)',
    draw: () => (
      <g>
        <Sprinkles c1="var(--sun)" c2="var(--spark-bright)" />
        <path d="M40 46h80v10a8 8 0 0 0 0 16v10H40V72a8 8 0 0 0 0-16z" transform="rotate(-8 80 64)" style={f('var(--sun)')} />
        <path d="M96 42l3 44" transform="rotate(-8 80 64)" style={{ ...s('var(--ink)', 2.5), strokeDasharray: '4 5' }} />
        <path d="M68 52l3.4 7 7.6 1.1-5.5 5.4 1.3 7.6-6.8-3.6-6.8 3.6 1.3-7.6-5.5-5.4 7.6-1.1z" transform="rotate(-8 80 64)" style={f('var(--coral)')} />
      </g>
    ),
  },
  gift: {
    bg: 'var(--paper)',
    draw: () => (
      <g>
        <Sprinkles c1="var(--coral)" c2="var(--sky)" />
        <rect x="52" y="56" width="56" height="44" rx="5" style={f('var(--coral)')} />
        <rect x="48" y="46" width="64" height="14" rx="4" style={f('var(--coral-ink)')} />
        <rect x="74" y="46" width="12" height="54" style={f('var(--sun)')} />
        <path d="M80 46c-6-12-22-14-22-5 0 6 12 6 22 5zM80 46c6-12 22-14 22-5 0 6-12 6-22 5z" style={f('var(--sun)')} />
      </g>
    ),
  },
}

/** The drawn illustration of a category (gift when there is none). Decorative: aria-hidden. */
export function ShopArt({ category, className }: { category?: ShopCategory | null; className?: string }) {
  const a = ART[category ?? 'gift'] ?? ART.gift
  return (
    <svg className={className} viewBox="0 0 160 120" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <rect width="160" height="120" style={f(a.bg)} />
      {a.draw()}
    </svg>
  )
}

/** A prize picture: the organiser's uploaded image when there is one, else the drawn illustration. */
export function PrizePicture({ imageUrl, category, className }: { imageUrl?: string; category?: ShopCategory | null; className?: string }) {
  return imageUrl
    ? <img className={className} src={imageUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
    : <ShopArt category={category} className={className} />
}
