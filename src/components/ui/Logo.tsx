import { brand } from '../../config/brand'
import './ui.css'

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
