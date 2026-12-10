import { brand } from '../../config/brand'
import './ui.css'

export function SparkMark({ size = 36, tone = 'ink' }: { size?: number; tone?: 'ink' | 'light' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="spark-mark">
      <rect width="64" height="64" rx="18" fill={tone === 'ink' ? 'var(--ink)' : 'var(--white)'} />
      <circle cx="29" cy="35" r="13" fill="var(--spark)" />
      <path d="M38.5 19.5a14 14 0 0 1 7 7" fill="none" stroke={tone === 'ink' ? 'var(--white)' : 'var(--ink)'} strokeWidth="4.2" strokeLinecap="round" />
      <circle cx="47.5" cy="16.5" r="3.6" fill="var(--sun)" />
    </svg>
  )
}

/** The wordmark's "g" carries a small heart inside its bowl. */
export function WordMark() {
  return (
    <>
      <span className="logo__g">
        g
        <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 21s-7.5-4.6-9.6-9.3C.9 8.3 3 4.5 6.8 4.5c2.2 0 3.6 1.2 5.2 3 1.6-1.8 3-3 5.2-3 3.8 0 5.9 3.8 4.4 7.2C19.5 16.4 12 21 12 21z" /></svg>
      </span>
      ivemitz<span className="logo__dot">.</span>
    </>
  )
}

export function Logo({ tone = 'ink' }: { tone?: 'ink' | 'light' }) {
  return (
    <a href="/" className={`logo logo--${tone}`} aria-label={`${brand.name} — דף הבית`}>
      <span className="logo__word" aria-hidden="true">
        <WordMark />
      </span>
    </a>
  )
}

/**
 * The wordmark as a picture (not a link), e.g. on the big screen or a campaign header.
 * role="img" makes screen readers read its name; an aria-label on a plain <span> would be ignored.
 */
export function LogoMark({ tone = 'ink', className = '' }: { tone?: 'ink' | 'light'; className?: string }) {
  return (
    <span className={`logo logo--${tone}`} role="img" aria-label={brand.name}>
      <span className={`logo__word ${className}`.trim()} aria-hidden="true">
        <WordMark />
      </span>
    </span>
  )
}
