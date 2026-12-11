/**
 * Owner screen for the reward shop (D5): open/close the shop, the catalog (name, description, points, stock,
 * per-participant limit, active) and the orders (fulfil / cancel). Server: R30/R31 via campaign-workspace `shop-*`.
 * Opens only when the server reports `capabilities.reward_shop` and the adapter has the owner calls; the demo uses
 * a local store and says so. Spending never lowers ranking (server rule): the copy says it plainly.
 */
import { useCallback, useEffect, useState } from 'react'
import { Check, Pencil, Plus, Store, X } from 'lucide-react'
import { modulesFor } from '../../../api/modules'
import { ownerShopOf, shopItemInputError, type OwnerShopApi, type OwnerShopCatalog, type OwnerShopItem, type OwnerShopItemInput, type OwnerShopOrder } from '../../../api/ownerShop'
import { RejectedError } from '../../../api/contracts'
import type { Campaign } from '../../../domain/app'
import { capsOf, withModules } from '../../../domain/modules'
import { liveAccepted } from '../../../config/accepted'
import { moduleErrorText } from '../../../components/campaign/modules'
import { Badge, Banner, Btn, DemoBadge, Field, Modal, Skel, Toggle, num, useToast } from '../../../components/ui/kit'
import { fmtDate, useDash } from '../ctx'

/** The owner shop API for this campaign, or null when it is not available here ("בקרוב"). */
export function ownerShopFor(c: Campaign, accepted: boolean = liveAccepted('rewardShop')): OwnerShopApi | null {
  // Live: the server must report the shop AND this build must have accepted 'reward-shop' (the runtime gate).
  if (!c.demo && (capsOf(c)?.rewardShop !== true || !accepted)) return null
  return ownerShopOf(modulesFor(c))
}

export function shopErrorText(e: unknown): string {
  if (e instanceof RejectedError) {
    if (e.code === 'INVALID_SHOP_ITEM' && e.message && e.message !== e.code) return e.message
    if (e.code === 'VERSION_CONFLICT' || e.code === 'CONFLICT') return 'משהו השתנה בינתיים (אולי בחלון אחר, או שכבר הוזמנו יותר יחידות מהמלאי החדש). רעננו ונסו שוב.'
  }
  return moduleErrorText(e)
}

const STATE: Record<OwnerShopOrder['state'], { t: string; tone: 'sun' | 'spark' | 'neutral' }> = {
  RESERVED: { t: 'ממתינה למסירה', tone: 'sun' },
  FULFILLED: { t: 'נמסרה', tone: 'spark' },
  CANCELLED: { t: 'בוטלה, הנקודות חזרו', tone: 'neutral' },
}

export const SHOP_RANK_NOTE = 'קנייה בחנות לא מורידה את המשתתף או את הקבוצה בדירוג: הניקוד והמקום בטבלה נשארים כמו שהם. רק יתרת הנקודות לקנייה יורדת.'

export function RewardShopModal({ onClose }: { onClose: () => void }) {
  const { c } = useDash()
  return (
    <Modal open onClose={onClose} title="ניהול חנות הפרסים" sub="המשתתפים קונים פרסים בנקודות שצברו. כל שינוי כאן נשמר מיד." width={680} foot={<Btn variant="ghost" onClick={onClose}>סגירה</Btn>}>
      <RewardShopManager key={c.id} />
    </Modal>
  )
}

export function RewardShopManager() {
  const { c, setC } = useDash()
  const toast = useToast()
  const shop = ownerShopFor(c)
  const [cat, setCat] = useState<OwnerShopCatalog | null>(null)
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [edit, setEdit] = useState<OwnerShopItemInput | null>(null)
  const [orders, setOrders] = useState<OwnerShopOrder[] | null>(null)
  const [cursor, setCursor] = useState<string | null>(null)
  const [ordersErr, setOrdersErr] = useState<string | null>(null)

  const loadOrders = useCallback(async (after: string | null) => {
    if (!shop) return
    try {
      const r = await shop.shopOrders(c.id, after)
      setOrders((o) => (after ? [...(o ?? []), ...r.orders] : r.orders)); setCursor(r.nextCursor); setOrdersErr(null)
    } catch (e) { setOrdersErr(shopErrorText(e)) }
  }, [shop, c.id])

  useEffect(() => {
    if (!shop) return
    let live = true
    shop.shopCatalog(c.id).then((x) => live && setCat(x), (e) => live && setLoadErr(shopErrorText(e)))
    void loadOrders(null)
    return () => { live = false }
  }, [shop, c.id, loadOrders])

  if (!shop) return <Banner tone="info"><Store size={14} /> חנות הפרסים עוד לא פתוחה בשרת הזה. היא תופיע כאן כשתהיה מוכנה.</Banner>

  const toggle = async (on: boolean) => {
    if (!cat) return
    setBusy(true)
    try {
      const x = await shop.shopToggle(c.id, on, cat.version)
      setCat(x)
      setC(withModules(c, { rewardShop: x.enabled }))
      toast(x.enabled ? 'החנות פתוחה למשתתפים' : 'החנות נסגרה', 'info')
    } catch (e) { toast(shopErrorText(e), 'err') } finally { setBusy(false) }
  }

  const saveItem = async (input: OwnerShopItemInput) => {
    if (!cat) return
    setBusy(true)
    try {
      let version = cat.version
      // The server keeps items under a shop row; the first save creates that row closed (nothing opens by itself).
      if (version === 0) { const x = await shop.shopToggle(c.id, false, 0); version = x.version; setCat(x) }
      const items = await shop.shopSaveItem(c.id, input)
      setCat((x) => (x ? { ...x, version, items } : x))
      setEdit(null)
      toast(input.version === 0 ? 'הפריט נוסף' : 'הפריט נשמר', 'info')
    } catch (e) { toast(shopErrorText(e), 'err') } finally { setBusy(false) }
  }

  const resolve = async (o: OwnerShopOrder, state: 'FULFILLED' | 'CANCELLED') => {
    setBusy(true)
    try {
      await shop.shopResolve(c.id, o.id, state)
      setOrders((l) => l?.map((x) => (x.id === o.id ? { ...x, state } : x)) ?? l)
      toast(state === 'FULFILLED' ? 'ההזמנה סומנה כנמסרה' : 'ההזמנה בוטלה והנקודות חזרו ליתרה', 'info')
    } catch (e) { toast(shopErrorText(e), 'err'); setBusy(false); return }
    // stock / availability changed on cancel: re-read the catalog. The cancel itself already succeeded, so a failed
    // re-read only leaves the old numbers on screen (no error toast for a cancel that went through).
    try { if (state === 'CANCELLED') setCat(await shop.shopCatalog(c.id)) } catch { /* keep the shown catalog */ } finally { setBusy(false) }
  }

  return (
    <div className="ui-stack rs">
      {c.demo && <p className="md-demo-note"><DemoBadge /> הדגמה: החנות, הפריטים וההזמנות לדוגמה נשמרים בדפדפן הזה בלבד, ולא מופיעים בדף הקמפיין.</p>}
      <Banner tone="info">{SHOP_RANK_NOTE}</Banner>
      {loadErr ? <Banner tone="warn">{loadErr}</Banner> : !cat ? <Skel h={120} /> : (
        <>
          <section className="tm rs__open" aria-labelledby="rs-open">
            <div className="rs__row">
              <h3 id="rs-open"><Store size={17} /> החנות {cat.enabled ? 'פתוחה' : 'סגורה'}</h3>
              <Toggle checked={cat.enabled} disabled={busy} label="חנות פתוחה למשתתפים" onChange={toggle} />
            </div>
            <p className="tm__d">{cat.enabled ? 'המשתתפים רואים את החנות בדף הקמפיין ויכולים להזמין פריטים פעילים.' : 'כשהחנות סגורה, המשתתפים לא רואים אותה. אפשר להכין את הפריטים מראש.'}</p>
          </section>

          <section className="tm" aria-labelledby="rs-items">
            <div className="rs__row">
              <h3 id="rs-items">פריטים <small className="num">({cat.items.length}/50)</small></h3>
              {!edit && cat.items.length < 50 && <Btn size="sm" variant="ghost" onClick={() => setEdit({ id: crypto.randomUUID(), name: '', description: '', points: 50, stock: 10, active: true, perProfileLimit: null, version: 0 })}><Plus /> פריט חדש</Btn>}
            </div>
            {edit && edit.version === 0 && <ItemForm value={edit} busy={busy} onCancel={() => setEdit(null)} onSave={saveItem} />}
            {!cat.items.length && !edit ? <p className="tm__d">עוד אין פריטים. מוסיפים פרס, קובעים כמה נקודות הוא עולה וכמה יחידות יש.</p> : (
              <ul className="rs__list">
                {cat.items.map((i) => edit?.id === i.id ? (
                  <li key={i.id}><ItemForm value={edit} busy={busy} onCancel={() => setEdit(null)} onSave={saveItem} /></li>
                ) : (
                  <li key={i.id} className="rs__item">
                    <div>
                      <b>{i.name}</b> {!i.active && <Badge>מוסתר</Badge>}
                      {i.description && <p>{i.description}</p>}
                      <small><span className="num">{num(i.points)}</span> נקודות · נשארו <span className="num">{num(i.available)}</span> מתוך <span className="num">{num(i.stock)}</span>{i.perProfileLimit ? <> · עד <span className="num">{i.perProfileLimit}</span> למשתתף</> : null}</small>
                    </div>
                    <Btn size="sm" variant="ghost" disabled={!!edit} onClick={() => setEdit(toInput(i))} aria-label={`עריכת ${i.name}`}><Pencil /> עריכה</Btn>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      <section className="tm" aria-labelledby="rs-orders">
        <h3 id="rs-orders">הזמנות</h3>
        <p className="tm__d">מסמנים "נמסר" כשהפרס עבר למשתתף. ביטול מחזיר את הנקודות ליתרת הקנייה שלו ואת היחידה למלאי.</p>
        {ordersErr ? <Banner tone="warn">{ordersErr}</Banner> : !orders ? <Skel h={60} /> : !orders.length ? <p className="tm__d">עוד אין הזמנות.</p> : (
          <ul className="rs__list">
            {orders.map((o) => <OrderRow key={o.id} o={o} busy={busy} onResolve={resolve} />)}
          </ul>
        )}
        {cursor && <Btn size="sm" variant="ghost" onClick={() => void loadOrders(cursor)}>עוד הזמנות</Btn>}
      </section>
    </div>
  )
}

const toInput = (i: OwnerShopItem): OwnerShopItemInput => ({ id: i.id, name: i.name, description: i.description, points: i.points, stock: i.stock, active: i.active, perProfileLimit: i.perProfileLimit, version: i.version })

function OrderRow({ o, busy, onResolve }: { o: OwnerShopOrder; busy: boolean; onResolve: (o: OwnerShopOrder, s: 'FULFILLED' | 'CANCELLED') => void }) {
  const [sure, setSure] = useState(false)
  const s = STATE[o.state]
  return (
    <li className="rs__item">
      <div>
        <b>{o.alias}</b> · {o.itemName} <Badge tone={s.tone}>{s.t}</Badge>
        <small><span className="num">{num(o.points)}</span> נקודות · {fmtDate(o.at)}</small>
      </div>
      {o.state === 'RESERVED' && (sure ? (
        <div className="rs__acts" role="group" aria-label={`ביטול ההזמנה של ${o.alias}`}>
          <Btn size="sm" variant="ghost" disabled={busy} onClick={() => setSure(false)}>לא</Btn>
          <Btn size="sm" variant="dark" busy={busy} onClick={() => onResolve(o, 'CANCELLED')}>כן, לבטל</Btn>
        </div>
      ) : (
        <div className="rs__acts">
          <Btn size="sm" variant="ghost" disabled={busy} onClick={() => setSure(true)} aria-label={`ביטול ההזמנה של ${o.alias}`}><X /> ביטול</Btn>
          <Btn size="sm" variant="dark" busy={busy} onClick={() => onResolve(o, 'FULFILLED')} aria-label={`סימון ההזמנה של ${o.alias} כנמסרה`}><Check /> נמסר</Btn>
        </div>
      ))}
    </li>
  )
}

function ItemForm({ value, busy, onSave, onCancel }: { value: OwnerShopItemInput; busy: boolean; onSave: (v: OwnerShopItemInput) => void; onCancel: () => void }) {
  const [v, setV] = useState(value)
  const [limit, setLimit] = useState(value.perProfileLimit ? String(value.perProfileLimit) : '')
  const intOf = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : NaN)
  const next: OwnerShopItemInput = { ...v, perProfileLimit: limit.trim() ? intOf(limit) : null }
  const err = shopItemInputError(next)
  const touched = v.name !== value.name || v.description !== value.description
  return (
    <form className="rs__form" onSubmit={(e) => { e.preventDefault(); if (!err) onSave(next) }} aria-label={value.version === 0 ? 'פריט חדש' : `עריכת ${value.name}`}>
      <Field label="שם הפריט">{(id) => <input id={id} className="ui-input" value={v.name} maxLength={100} onChange={(e) => setV({ ...v, name: e.target.value })} />}</Field>
      <Field label="תיאור קצר (לא חובה)">{(id) => <input id={id} className="ui-input" value={v.description} maxLength={300} onChange={(e) => setV({ ...v, description: e.target.value })} />}</Field>
      <div className="ui-grid-2">
        <Field label="מחיר בנקודות">{(id) => <input id={id} className="ui-input" type="number" inputMode="numeric" min={1} value={Number.isFinite(v.points) ? v.points : ''} onChange={(e) => setV({ ...v, points: intOf(e.target.value) })} />}</Field>
        <Field label="כמות במלאי">{(id) => <input id={id} className="ui-input" type="number" inputMode="numeric" min={0} max={10000} value={Number.isFinite(v.stock) ? v.stock : ''} onChange={(e) => setV({ ...v, stock: intOf(e.target.value) })} />}</Field>
      </div>
      <Field label="עד כמה למשתתף" hint="ריק = בלי מגבלה. 1 עד 100.">{(id, d) => <input id={id} aria-describedby={d} className="ui-input" type="number" inputMode="numeric" min={1} max={100} value={limit} onChange={(e) => setLimit(e.target.value)} />}</Field>
      <label className="rs__check"><input type="checkbox" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} /> מוצג למשתתפים</label>
      {err && (touched || value.version > 0) && <p className="tm__err" role="alert">{err}</p>}
      <div className="tm__acts">
        <Btn type="button" variant="ghost" size="sm" disabled={busy} onClick={onCancel}>ביטול</Btn>
        <Btn type="submit" variant="dark" size="sm" busy={busy} disabled={!!err}>{value.version === 0 ? 'הוספה' : 'שמירה'}</Btn>
      </div>
    </form>
  )
}
