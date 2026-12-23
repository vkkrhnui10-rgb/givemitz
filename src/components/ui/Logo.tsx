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

/** Google's "G" for the sign-in button: the same in the wizard and in the login page. */
export const GoogleMark = () => <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
