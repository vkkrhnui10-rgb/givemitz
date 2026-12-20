import type { Page } from '@playwright/test'

/**
 * בדיקות אבחון לדוח (e2e/REPORT.md). הן לא מכשילות שום בדיקה, רק אוספות נתונים לכל מסך בצילומים.
 */

/** אלמנטים שבולטים מעבר לרוחב המסך, ואם יש גלילה לצדדים. */
export async function probeOverflow(page: Page) {
  return page.evaluate(() => {
    const se = document.scrollingElement ?? document.documentElement
    const w = document.documentElement.clientWidth
    const out: string[] = []
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      const r = el.getBoundingClientRect()
      if (r.width === 0 || r.height === 0) continue
      if (r.right > w + 1 || r.left < -1) {
        const cls = typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''
        out.push(`${el.tagName.toLowerCase()}${cls} [${Math.round(r.left)}..${Math.round(r.right)}]`)
        if (out.length >= 8) break
      }
    }
    return { scrollWidth: se.scrollWidth, clientWidth: se.clientWidth, overflow: se.scrollWidth > se.clientWidth + 1, offenders: out }
  })
}

/** מילים באנגלית שמשתמש רגיל רואה: טקסט גלוי, placeholder ו-title. שמות מותג וכתובות לא נספרים. */
export async function probeEnglish(page: Page) {
  return page.evaluate(() => {
    const ALLOW = /^(GiveMitz|Givemitz|ivemitz|WhatsApp|Whatsapp|Google|Facebook|Instagram|TikTok|YouTube|Claude|Anthropic|PDF|CSV|QR|SMS|PWA|Excel|Grow|Make|Bit|PayBox|Apple|Android|iPhone|Chrome|Safari|Turnstile|Supabase|Heebo|Polin|Outfit|Bingo|GiveMitz Live|Live|OK)$/i
    const seen = new Map<string, string>()
    const visible = (el: Element | null) => {
      if (!el) return false
      const r = (el as HTMLElement).getBoundingClientRect()
      if (r.width === 0 || r.height === 0) return false
      const cs = getComputedStyle(el)
      return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05
    }
    const consider = (text: string, where: string) => {
      const t = text.replace(/\s+/g, ' ').trim()
      if (!t) return
      const cleaned = t.replace(/https?:\/\/\S+|localhost\S*|\S+@\S+\.\S+|#\/\S*|\b[\w-]+\.(com|co\.il|app|dev|io|org)\S*/gi, ' ')
      const words = (cleaned.match(/[A-Za-z][A-Za-z'’-]{2,}/g) ?? []).filter((w) => !ALLOW.test(w))
      if (!words.length) return
      if (!seen.has(t)) seen.set(t, where)
    }
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const p = n.parentElement
      if (!p || ['SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'PRE', 'KBD'].includes(p.tagName)) continue
      if (!visible(p)) continue
      consider(n.textContent ?? '', p.tagName.toLowerCase() + (p.className && typeof p.className === 'string' ? '.' + p.className.split(/\s+/)[0] : ''))
    }
    for (const el of Array.from(document.querySelectorAll('[placeholder],[title]'))) {
      if (!visible(el)) continue
      const ph = el.getAttribute('placeholder')
      if (ph) consider(ph, `placeholder של ${el.tagName.toLowerCase()}`)
      const ti = el.getAttribute('title')
      if (ti) consider(ti, `title של ${el.tagName.toLowerCase()}`)
    }
    return Array.from(seen, ([text, where]) => ({ text: text.slice(0, 160), where })).slice(0, 40)
  })
}

/**
 * כפתורים שלא עושים כלום (מועמדים): כפתור או קישור גלוי ופעיל שאין עליו ולא על ההורים הקרובים שלו שום מטפל אירוע של React,
 * שאינו כפתור שליחה בטופס, ושאין לו כתובת אמיתית. זה ניחוש מבוסס מאפייני React, ולכן כל מועמד נבדק בעין לפני שנכנס לדוח.
 */
export async function probeDeadControls(page: Page) {
  return page.evaluate(() => {
    const HANDLERS = ['onClick', 'onPointerDown', 'onPointerUp', 'onMouseDown', 'onMouseUp', 'onTouchStart', 'onTouchEnd', 'onKeyDown', 'onChange', 'onInput', 'onClickCapture', 'onPointerDownCapture']
    const propsOf = (el: Element): Record<string, unknown> | null => {
      const key = Object.keys(el).find((k) => k.startsWith('__reactProps$'))
      return key ? ((el as unknown as Record<string, unknown>)[key] as Record<string, unknown>) : null
    }
    const hasHandler = (el: Element) => { const p = propsOf(el); return !!p && HANDLERS.some((h) => typeof p[h] === 'function') }
    const out: { name: string; tag: string; html: string }[] = []
    const els = Array.from(document.querySelectorAll('button, a, [role="button"], [role="tab"], [role="link"], [role="menuitem"], [role="switch"], [role="checkbox"]'))
    for (const el of els) {
      const r = el.getBoundingClientRect()
      if (r.width === 0 || r.height === 0) continue
      const cs = getComputedStyle(el)
      if (cs.visibility === 'hidden' || cs.display === 'none' || cs.pointerEvents === 'none') continue
      if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') continue
      if (el.tagName === 'A') {
        const href = el.getAttribute('href')
        // href="#" מוביל לדף הבית (ניתוב לפי hash), ולכן נחשב לקישור אמיתי
        if (href && !href.startsWith('javascript:')) continue
      }
      if (el.tagName === 'BUTTON') {
        const type = (el as HTMLButtonElement).type
        const form = (el as HTMLButtonElement).form
        if (type === 'submit' && form) continue
        if (type === 'reset' && form) continue
      }
      if (el.closest('label, summary, details > summary')) continue
      if (el.hasAttribute('popovertarget') || el.hasAttribute('commandfor')) continue
      let ok = false
      for (let a: Element | null = el, i = 0; a && i < 5; a = a.parentElement, i++) if (hasHandler(a)) { ok = true; break }
      if (ok) continue
      const name = (el.getAttribute('aria-label') ?? (el as HTMLElement).innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)
      out.push({ name, tag: el.tagName.toLowerCase(), html: el.outerHTML.slice(0, 200) })
      if (out.length >= 25) break
    }
    return out
  })
}
