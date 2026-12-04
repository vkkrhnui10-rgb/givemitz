import type { ReactNode, MouseEventHandler } from 'react'
import { ChevronLeft } from 'lucide-react'
import './ui.css'

type Variant = 'primary' | 'dark' | 'ghost' | 'ghost-light' | 'white'

interface Props {
  children: ReactNode
  variant?: Variant
  size?: 'md' | 'lg' | 'sm'
  href?: string
  icon?: ReactNode
  iconStart?: ReactNode
  onClick?: MouseEventHandler
  className?: string
  type?: 'button' | 'submit'
  ariaPressed?: boolean
}

export function Button({ children, variant = 'primary', size = 'md', href, icon, iconStart, onClick, className = '', type = 'button', ariaPressed }: Props) {
  const cls = `btn btn--${variant} btn--${size} ${className}`
  void icon
  void iconStart
  const inner = (
    <>
      <span className="btn__label">{children}</span>
      <ChevronLeft className="btn__chev" aria-hidden="true" />
    </>
  )
  if (href)
    return (
      <a href={href} className={cls} onClick={onClick}>
        {inner}
      </a>
    )
  return (
    <button type={type} className={cls} onClick={onClick} aria-pressed={ariaPressed}>
      {inner}
    </button>
  )
}
