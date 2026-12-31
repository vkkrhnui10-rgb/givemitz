/**
 * ws-shop: the participant reward shop (phone first, RTL). Wallet (points to spend vs the ranking score), prize gallery
 * with pictures or drawn illustrations, stock / sold-out / affordability, a confirm step, a light celebration
 * (still under prefers-reduced-motion), "ההזמנות שלי" with statuses, and every loading / empty / error state.
 *
 * Truth: every number comes from the server's view (live) or the labelled demo store; the server decides each buy.
 * A buy keeps one request id per intent on this device (src/api/live/modules.ts), so "try again" after a lost answer
 * can never order twice. In `preview` (owner) mode the same screen shows the catalog with buying switched off.
 */
import { count } from '../../lib/count'
import { useCallback, useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react'
import { ArrowRight, Gift, PackageCheck, RefreshCw, ShoppingBag, Sparkles, TrendingUp } from 'lucide-react'
import { modulesFor, type ShopItem, type ShopView } from '../../api/modules'
import { RejectedError, UncertainError, UnavailableError } from '../../api/contracts'
import { SHOP_CATEGORIES, type ShopCategory } from '../../api/shopCategories'
import type { Campaign } from '../../domain/app'
import { Badge, Banner, Btn, DemoBadge, Empty, Modal, Skel, SubTabs, Ago, cx, num } from '../../components/ui/kit'
import { moduleErrorText } from '../../components/campaign/modules'
import { PrizePicture } from './ShopArt'
import { CATEGORY_LABEL, ORDER_STATE, affordRatio, explainRefusal, itemStatus, mineOf, prefersReducedMotion, statusText } from './shopLogic'
import { registerParticipantSlot } from '../participant/slots'
import './shop.css'

export const SHOP_RANK_LINE = 'מימוש פרסים לא מוריד אותך בדירוג: הניקוד בטבלה נשאר כמו שהוא. רק יתרת הנקודות לממש יורדת.'

type Step = { k: 'list' } | { k: 'confirm'; item: ShopItem } | { k: 'done'; item: ShopItem; replayed: boolean }
type BuyErr = { text: string; uncertain: boolean } | null

function loadError(e: unknown): string {
  if (e instanceof UnavailableError) return 'החנות לא זמינה כרגע.'
  return moduleErrorText(e)
}

type ShopProps = { c: Campaign; profileId?: string; preview?: ShopView; onChanged?: () => void }

/** The shop as a sheet (dialog). Closed = unmounted, so every opening starts fresh at the prize list. */
export function ShopSheet({ open, onClose, ...p }: ShopProps & { open: boolean; onClose: () => void }) {
  return <Modal open={open} onClose={onClose} title="חנות הפרסים" width={760}><ShopBody {...p} /></Modal>
}

/** The shop itself. `preview` = the owner's look at the participant screen (no profile, buying off). */
export function ShopBody({ c, profileId, preview, onChanged }: ShopProps) {
  const m = modulesFor(c)
  const [view, setView] = useState<ShopView | null>(preview ?? null)
  const [err, setErr] = useState<string | null>(null)
  const [tab, setTab] = useState<'prizes' | 'orders'>('prizes')
  const [cat, setCat] = useState<ShopCategory | 'all'>('all')
  const [step, setStep] = useState<Step>({ k: 'list' })
  const [busy, setBusy] = useState(false)
  const [buyErr, setBuyErr] = useState<BuyErr>(null)
  const [say, setSay] = useState('')
  const [tick, setTick] = useState(0)
  const head = useRef<HTMLHeadingElement>(null)

  useEffect(() => { if (preview) setView(preview) }, [preview])
  useEffect(() => {
    if (preview) return
    if (!profileId || !m?.shopView) { setErr('החנות לא זמינה כרגע.'); return }
    let live = true
    setErr(null)
    Promise.resolve().then(() => m.shopView!(c.id, profileId)).then((v) => { if (live) { if (v) setView(v); else setErr('החנות לא זמינה כרגע.') } }, (e) => live && setErr(loadError(e)))
    return () => { live = false }
  }, [preview, profileId, c.id, m, tick])
  // Move focus to the new step's heading (the sheet keeps its focus trap).
  useEffect(() => { if (step.k !== 'list') setTimeout(() => head.current?.focus(), 40) }, [step])

  const go = (s: Step) => { setBuyErr(null); setSay(''); setStep(s) }
  const buy = async (item: ShopItem) => {
    if (!profileId || !m?.shopBuy || preview || busy) return
    setBusy(true); setBuyErr(null)
    try {
      const r = await m.shopBuy(c.id, profileId, { id: item.id, version: item.version })
      setView((v) => (v ? { ...v, wallet: r.wallet } : v))
      setStep({ k: 'done', item, replayed: r.replayed })
      setSay(r.replayed ? `ההזמנה של ${item.name} כבר נקלטה קודם.` : `הפרס ${item.name} שמור לך. נשארו ${count(r.wallet.available, 'נקודה אחת', 'נקודות')} לממש.`)
      onChanged?.()
      try { setView(await m.shopView!(c.id, profileId)) } catch { /* the receipt's wallet is already shown */ }
    } catch (e) {
      if (e instanceof UncertainError) {
        setBuyErr({ text: 'לא בטוח שההזמנה נקלטה, כי החיבור נקטע. אפשר ללחוץ "לנסות שוב": זו אותה הזמנה, והיא לא תיקלט פעמיים.', uncertain: true })
      } else if (e instanceof RejectedError) {
        let text: string | null = null
        try { const fresh = await m.shopView!(c.id, profileId); setView(fresh); text = explainRefusal(fresh, item) } catch { /* keep the generic text */ }
        setBuyErr({ text: text ?? (e.code === 'VERSION_CONFLICT' ? 'משהו השתנה בינתיים. חזרו לחנות ונסו שוב.' : 'אי אפשר לממש את הפרס הזה כרגע.'), uncertain: false })
      } else setBuyErr({ text: moduleErrorText(e), uncertain: false })
    } finally { setBusy(false) }
  }

  const items = view?.items ?? []
  const cats = useMemo(() => SHOP_CATEGORIES.filter((k) => items.some((i) => i.category === k)), [items])
  const [onlyBuyable, setOnlyBuyable] = useState(false)
  const buyable = (i: ShopItem) => !!view && i.available > 0 && i.points <= view.wallet.available
  const someBuyable = !preview && items.some(buyable) && items.some((i) => !buyable(i))
  // Sold-out prizes go last and the ones you can get now go first; within each group the organiser's order stays.
  const rank = (i: ShopItem) => (i.available < 1 ? 2 : buyable(i) || preview ? 0 : 1)
  const shown = (cat === 'all' ? items : items.filter((i) => i.category === cat)).filter((i) => !onlyBuyable || buyable(i)).map((i, n) => [i, n] as const).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map((x) => x[0])
  const reserved = view?.orders.filter((o) => o.state === 'RESERVED').length ?? 0

  return (
      <div className="shop" data-step={step.k}>
        <p className="sr-only" aria-live="polite">{say}</p>
        {preview && <p className="shop__note"><Badge tone="ink">תצוגה מקדימה</Badge> כך המשתתפים רואים את החנות. היתרה כאן לדוגמה, ואי אפשר להזמין מהתצוגה.</p>}
        {!preview && c.demo && view && <p className="shop__note"><DemoBadge /> הדגמה: הפרסים לדוגמה{view.demoBonus ? <>, וקיבלת <b className="num">{num(view.demoBonus)}</b> נקודות התחלה כדי לנסות</> : null}. בקמפיין אמיתי היתרה היא רק מנקודות שאושרו.</p>}
        {err ? (
          <Banner tone="warn" action={<Btn size="sm" variant="ghost" onClick={() => setTick((t) => t + 1)}><RefreshCw /> לנסות שוב</Btn>}>{err}</Banner>
        ) : !view ? (
          <div className="shop__loading" aria-busy="true" aria-label="טוען את החנות"><Skel h={112} r={20} /><div className="shop__grid">{[0, 1, 2, 3].map((n) => <Skel key={n} h={230} r={16} />)}</div></div>
        ) : step.k === 'confirm' ? (
          <Confirm c={c} item={step.item} view={view} busy={busy} err={buyErr} head={head} onBack={() => go({ k: 'list' })} onBuy={() => void buy(step.item)} />
        ) : step.k === 'done' ? (
          <Done item={step.item} view={view} replayed={step.replayed} head={head} onOrders={() => { go({ k: 'list' }); setTab('orders') }} onBack={() => go({ k: 'list' })} />
        ) : (
          <>
            <Wallet view={view} preview={!!preview} />
            {!view.enabled ? <Banner tone="info">החנות סגורה כרגע. ההזמנות שכבר עשית מופיעות כאן.</Banner>
              : !view.canBuy && <Banner tone="info">אפשר לראות את הפרסים, ולממש רק בזמן שהקמפיין פעיל.</Banner>}
            <SubTabs label="חנות הפרסים" value={tab} onChange={setTab} items={[{ id: 'prizes', label: `פרסים (${items.length})` }, { id: 'orders', label: reserved ? `ההזמנות שלי · ${reserved} ממתינות` : `ההזמנות שלי (${view.orders.length})` }]} />
            {tab === 'prizes' ? (
              <div role="tabpanel" aria-label="פרסים">
                {(cats.length > 1 || someBuyable) && (
                  <div className="shop__cats" role="group" aria-label="סינון">
                    {someBuyable && <button type="button" className="ui-chip shop__now" aria-pressed={onlyBuyable} onClick={() => setOnlyBuyable((v) => !v)}>אפשר לממש עכשיו</button>}
                    {(['all', ...cats] as const).map((k) => <button key={k} type="button" className="ui-chip" aria-pressed={cat === k} onClick={() => setCat(k)}>{k === 'all' ? 'הכול' : CATEGORY_LABEL[k]}</button>)}
                  </div>
                )}
                {!items.length ? <Empty icon={<Gift />} title="עוד אין פרסים בחנות">{view.enabled ? 'המארגנים עוד לא הוסיפו פרסים. הנקודות שלך נשמרות.' : 'כשהחנות תיפתח, הפרסים יופיעו כאן.'}</Empty> : (
                  <ul className="shop__grid">
                    {shown.map((i) => <PrizeCard key={i.id} item={i} view={view} preview={!!preview} onPick={() => go({ k: 'confirm', item: i })} />)}
                  </ul>
                )}
              </div>
            ) : (
              <div role="tabpanel" aria-label="ההזמנות שלי"><MyOrders view={view} /></div>
            )}
          </>
        )}
      </div>
  )
}

function Wallet({ view, preview }: { view: ShopView; preview: boolean }) {
  const w = view.wallet
  return (
    <section className="shop__wallet" aria-label="הנקודות שלך">
      <div className="shop__wallet-main">
        <span className="shop__wallet-k">{preview ? 'יתרה לדוגמה' : 'אפשר לממש עכשיו'}</span>
        <b className="shop__wallet-v num">{num(w.available)}</b>
        <span className="shop__wallet-u">נקודות</span>
      </div>
      <dl className="shop__wallet-side">
        <div><dt><TrendingUp aria-hidden="true" /> הניקוד שלך בדירוג</dt><dd className="num">{num(w.earned)}</dd></div>
        <div><dt><PackageCheck aria-hidden="true" /> מומש עד עכשיו</dt><dd className="num">{num(w.spent)}</dd></div>
      </dl>
      <p className="shop__wallet-note">{SHOP_RANK_LINE}</p>
      {(w.deficit ?? 0) > 0 && <p className="shop__wallet-warn" role="note">אחרי תיקון ניקוד, מימשת <b className="num">{num(w.deficit!)}</b> נקודות יותר ממה שיש לך. אפשר לממש שוב כשתצברו נקודות.</p>}
    </section>
  )
}

function PrizeCard({ item: i, view, preview, onPick }: { item: ShopItem; view: ShopView; preview: boolean; onPick: () => void }) {
  const st = preview ? (i.available < 1 ? { kind: 'soldOut' as const } : { kind: 'ok' as const }) : itemStatus(view, i)
  const why = statusText(st)
  const sid = useId()
  const low = i.available > 0 && i.available <= 3
  const mine = mineOf(view, i.id)
  const act = preview ? 'תצוגה בלבד' : st.kind === 'soldOut' ? 'נגמר' : 'לממש'
  return (
    <li className={cx('shop__card', st.kind === 'soldOut' && 'is-out', st.kind === 'ok' && 'is-ok')}>
      <div className="shop__pic">
        <PrizePicture imageUrl={i.imageUrl} category={i.category} />
        {st.kind === 'soldOut' ? <span className="shop__flag is-out">נגמר</span> : low ? <span className="shop__flag">{i.available === 1 ? 'נשאר אחרון!' : <>נשארו <span className="num">{i.available}</span></>}</span> : null}
        {i.category && <span className="shop__cat">{CATEGORY_LABEL[i.category]}</span>}
      </div>
      <div className="shop__body">
        <h3 className="shop__name">{i.name}</h3>
        {i.description && <p className="shop__desc">{i.description}</p>}
        <p className="shop__price"><b className="num">{num(i.points)}</b> נקודות</p>
        {st.kind === 'short' && (
          <div className="shop__afford">
            <span className="shop__bar" role="progressbar" aria-label={`התקדמות לפרס ${i.name}`} aria-valuemin={0} aria-valuemax={i.points} aria-valuenow={view.wallet.available}><i style={{ transform: `scaleX(${Math.max(0.03, affordRatio(view.wallet.available, i.points))})` }} /></span>
          </div>
        )}
        <p id={sid} className={cx('shop__why', st.kind === 'ok' && mine > 0 && 'is-mine')}>{why ?? (mine > 0 ? `כבר מימשת ${mine === 1 ? 'אחד' : num(mine)}` : i.perProfileLimit ? `עד ${i.perProfileLimit} למשתתף` : ' ')}</p>
        <Btn size="sm" variant={st.kind === 'ok' ? 'primary' : 'soft'} block disabled={preview || st.kind !== 'ok'} aria-describedby={sid} onClick={onPick} aria-label={`${act}: ${i.name}, ${num(i.points)} נקודות`}>
          {act}
        </Btn>
      </div>
    </li>
  )
}

function Confirm({ c, item, view, busy, err, head, onBack, onBuy }: { c: Campaign; item: ShopItem; view: ShopView; busy: boolean; err: BuyErr; head: RefObject<HTMLHeadingElement | null>; onBack: () => void; onBuy: () => void }) {
  const after = view.wallet.available - item.points
  const now = view.items.find((i) => i.id === item.id)
  // The fresh view decides: gone, changed, sold out, over the cap or too expensive → no second try from here.
  const stale = !now || now.version !== item.version || itemStatus(view, now).kind !== 'ok'
  return (
    <div className="shop__step">
      <button type="button" className="ui-link shop__back" onClick={onBack}><ArrowRight aria-hidden="true" /> חזרה לחנות</button>
      <div className="shop__confirm">
        <div className="shop__pic shop__pic--lg"><PrizePicture imageUrl={item.imageUrl} category={item.category} /></div>
        <div className="shop__confirm-txt">
          <h3 ref={head} tabIndex={-1} className="shop__step-h">לממש את "{item.name}"?</h3>
          {item.description && <p className="shop__desc">{item.description}</p>}
          <dl className="shop__sum">
            <div><dt>מחיר</dt><dd><b className="num">{num(item.points)}</b> נקודות</dd></div>
            <div><dt>היתרה שלך עכשיו</dt><dd className="num">{num(view.wallet.available)}</dd></div>
            <div className="is-after"><dt>אחרי המימוש</dt><dd className="num">{num(Math.max(0, after))}</dd></div>
          </dl>
          <p className="shop__fine">המארגנים ימסרו לך את הפרס. הניקוד שלך בדירוג לא משתנה.{c.demo ? ' (הדגמה: ההזמנה נשמרת רק בדפדפן הזה.)' : ''}</p>
          {err && <p className={cx('shop__err', err.uncertain && 'is-unsure')} role="alert">{err.text}</p>}
          <div className="shop__acts">
            <Btn variant="ghost" onClick={onBack} disabled={busy}>לא עכשיו</Btn>
            <Btn busy={busy} disabled={stale && !err?.uncertain} onClick={onBuy}>{err?.uncertain ? 'לנסות שוב' : 'כן, לממש'}</Btn>
          </div>
        </div>
      </div>
    </div>
  )
}

function Done({ item, view, replayed, head, onOrders, onBack }: { item: ShopItem; view: ShopView; replayed: boolean; head: RefObject<HTMLHeadingElement | null>; onOrders: () => void; onBack: () => void }) {
  const still = prefersReducedMotion()
  return (
    <div className="shop__step shop__done">
      <div className={cx('shop__cele', still && 'is-still')} aria-hidden="true">
        <div className="shop__pic shop__pic--lg"><PrizePicture imageUrl={item.imageUrl} category={item.category} /></div>
        {!still && Array.from({ length: 12 }, (_, n) => <i key={n} style={{ ['--a' as string]: `${n * 30}deg`, ['--d' as string]: `${(n % 4) * 0.05}s` }} />)}
        <Sparkles className="shop__cele-star" />
      </div>
      <h3 ref={head} tabIndex={-1} className="shop__step-h">{replayed ? 'ההזמנה כבר נקלטה קודם' : 'הפרס שמור לך!'}</h3>
      <p className="shop__done-t"><b>{item.name}</b> מחכה לך. המארגנים ימסרו אותו, ואפשר לעקוב בלשונית "ההזמנות שלי".</p>
      <p className="shop__done-w">נשארו לך <b className="num">{num(view.wallet.available)}</b> נקודות לממש · הדירוג לא השתנה</p>
      <div className="shop__acts shop__acts--c">
        <Btn variant="ghost" onClick={onBack}>חזרה לחנות</Btn>
        <Btn variant="dark" onClick={onOrders}>להזמנות שלי</Btn>
      </div>
    </div>
  )
}

function MyOrders({ view }: { view: ShopView }) {
  if (!view.orders.length) return <Empty icon={<ShoppingBag />} title="עוד לא מימשת פרסים">כשתממשו פרס, הוא יופיע כאן עם המצב שלו.</Empty>
  const art = (id?: string) => view.items.find((i) => i.id === id)
  return (
    <ul className="shop__orders">
      {view.orders.map((o) => {
        const s = ORDER_STATE[o.state], i = art(o.itemId)
        return (
          <li key={o.id} className={`is-${o.state.toLowerCase()}`}>
            <span className="shop__thumb"><PrizePicture imageUrl={i?.imageUrl} category={i?.category} /></span>
            <span className="shop__o-txt"><b>{o.itemName}</b><small><span className="num">{num(o.points)}</span> נקודות · <Ago ts={Date.parse(o.at)} /> · {s.hint}</small></span>
            <Badge tone={s.tone}>{s.t}</Badge>
          </li>
        )
      })}
    </ul>
  )
}

/** Demo only: is the labelled demo shop open (sync read; the store opens by default with sample prizes)? */
function demoShopOpen(cid: string): boolean {
  try { const v = localStorage.getItem(`givemitz:demo:shop:v2:${cid}`); return v ? JSON.parse(v)?.enabled !== false : true } catch { return true }
}

/** Is the participant shop offered for this campaign? Live: the server's public switch; demo: the demo store. */
export function shopOffered(c: Campaign, live: boolean | undefined): boolean {
  if (c.demo) return demoShopOpen(c.id)
  return live === true && !!modulesFor(c)?.shopView
}

/** Campaign page card: an inviting entry to the shop with the participant's spendable points. */
export function ShopEntry({ c, profileId, earned = 0, onNeedProfile }: { c: Campaign; profileId?: string; /** the person's approved points now: a new report moves the balance on the card without asking the server */ earned?: number; onNeedProfile: () => void }) {
  const m = modulesFor(c)
  const [open, setOpen] = useState(false)
  const [peek, setPeek] = useState<ShopView | null>(null)
  const [tick, setTick] = useState(0)
  const refresh = useCallback(() => setTick((t) => t + 1), [])
  const now = useRef(earned); now.current = earned
  const [at, setAt] = useState(0)
  useEffect(() => {
    if (!profileId || !m?.shopView) { setPeek(null); return }
    let live = true
    Promise.resolve().then(() => m.shopView!(c.id, profileId)).then((v) => { if (live) { setPeek(v ?? null); setAt(now.current) } }, () => live && setPeek(null))
    return () => { live = false }
  }, [c.id, profileId, m, tick, open])
  if (!m?.shopView) return null
  const have = Math.max(0, (peek?.wallet.available ?? 0) + Math.max(0, earned - Math.max(at, peek?.wallet.earned ?? 0)))
  const waiting = peek?.orders.filter((o) => o.state === 'RESERVED').length ?? 0
  const cheapest = peek?.items.filter((i) => i.available > 0).reduce<number | null>((a, i) => (a === null || i.points < a ? i.points : a), null) ?? null
  const pics = (peek?.items ?? []).slice(0, 3)
  return (
    <section className="shop-entry" aria-labelledby="shop-entry-t">
      <div className="shop-entry__art" aria-hidden="true">
        {(pics.length ? pics : [{ id: 'a', category: 'treat' }, { id: 'b', category: 'game' }, { id: 'c', category: 'gift' }] as Partial<ShopItem>[]).map((i, n) => (
          <span key={i.id ?? n} className={`shop-entry__tile t${n}`}><PrizePicture imageUrl={i.imageUrl} category={i.category} /></span>
        ))}
      </div>
      <div className="shop-entry__txt">
        <h2 id="shop-entry-t">חנות הפרסים {c.demo && <DemoBadge />}</h2>
        {peek ? (
          <p>יש לך <b className="num">{num(have)}</b> נקודות לממש{cheapest !== null && have < cheapest ? <> · הפרס הקרוב ב-<span className="num">{num(cheapest)}</span></> : null}. הדירוג לא יורד.</p>
        ) : <p>מממשים נקודות שצברתם בפרסים. המימוש לא מוריד אתכם בדירוג.</p>}
        {waiting > 0 && <p className="shop-entry__wait"><Gift aria-hidden="true" /> {waiting === 1 ? 'פרס אחד מחכה למסירה' : <><span className="num">{waiting}</span> פרסים מחכים למסירה</>}</p>}
      </div>
      <Btn variant="dark" onClick={() => (profileId ? setOpen(true) : onNeedProfile())}><ShoppingBag /> לחנות</Btn>
      {profileId && <ShopSheet c={c} profileId={profileId} open={open} onClose={() => setOpen(false)} onChanged={refresh} />}
    </section>
  )
}

/** Personal-area slot ('pending-prizes'): prizes waiting to be handed over, with a way into the shop. */
export function PendingPrizes({ campaign: c, profileId }: { campaign: Campaign; profileId: string }) {
  const m = modulesFor(c)
  const [v, setV] = useState<ShopView | null>(null)
  const [open, setOpen] = useState(false)
  const offered = shopOffered(c, (c as Campaign & { modules?: { rewardShop?: boolean } }).modules?.rewardShop)
  useEffect(() => {
    if (!offered || !m?.shopView) return
    let live = true
    Promise.resolve().then(() => m.shopView!(c.id, profileId)).then((x) => live && setV(x ?? null), () => live && setV(null))
    return () => { live = false }
  }, [c.id, profileId, m, offered, open])
  if (!v) return null
  const waiting = v.orders.filter((o) => o.state === 'RESERVED')
  if (!waiting.length && !v.enabled) return null
  // The personal area is already a dialog: the shop opens inside it (a second dialog would fight it for focus/Escape).
  if (open) return (
    <section aria-label="חנות הפרסים" className="shop-slot">
      <div className="shop-slot__top"><h3 className="pa__h"><ShoppingBag size={17} aria-hidden="true" /> חנות הפרסים</h3><Btn size="sm" variant="ghost" onClick={() => setOpen(false)}><ArrowRight /> חזרה לאזור שלי</Btn></div>
      <ShopBody c={c} profileId={profileId} />
    </section>
  )
  return (
    <section aria-label="פרסים שמחכים לך" className="shop-slot">
      <h3 className="pa__h"><Gift size={17} aria-hidden="true" /> {waiting.length ? 'פרסים שמחכים לך' : 'חנות הפרסים'} {c.demo && <DemoBadge />}</h3>
      {waiting.length > 0 && (
        <ul className="pa__list">
          {waiting.map((o) => { const i = v.items.find((x) => x.id === o.itemId); return (
            <li key={o.id}><span className="shop__thumb"><PrizePicture imageUrl={i?.imageUrl} category={i?.category} /></span><span><b>{o.itemName}</b><small>הוזמן <Ago ts={Date.parse(o.at)} /> · המארגנים ימסרו אותו</small></span><Badge tone="sun">ממתין למסירה</Badge></li>
          ) })}
        </ul>
      )}
      <p className="shop-slot__line">יש לך <b className="num">{num(v.wallet.available)}</b> נקודות לממש. <Btn size="sm" variant="soft" onClick={() => setOpen(true)}><ShoppingBag /> לחנות</Btn></p>
    </section>
  )
}

// The personal area shows waiting prizes through its slot (ws-participant API).
registerParticipantSlot('pending-prizes', PendingPrizes)
