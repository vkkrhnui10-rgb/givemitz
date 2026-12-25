/**
 * Owner screen for the reward shop (D5 → ws-shop). Open/close the shop, the catalog (picture, category, price, stock,
 * per-participant limit, shown/hidden), a preview of the participant screen, the deliveries waiting ("נמסר" / cancel,
 * where cancel returns the points through the server's own path), the history and a CSV of the orders.
 * Server: R30/R31 (+ R65 categories) via campaign-workspace `shop-*`. Opens only when the server reports
 * `capabilities.reward_shop` and this build accepted 'reward-shop'; the demo uses the labelled local store.
 * Spending never lowers ranking (server rule): the copy says it plainly.
 */
import { count } from '../../../lib/count'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Download, Eye, EyeOff, ImagePlus, Pencil, Plus, Store, Trash2, X } from 'lucide-react'
import { modulesFor, type ShopView } from '../../../api/modules'
import { ownerShopOf, shopItemInputError, type OwnerShopApi, type OwnerShopCatalog, type OwnerShopItem, type OwnerShopItemInput, type OwnerShopOrder, type ShopImage } from '../../../api/ownerShop'
import { SHOP_CATEGORIES, type ShopCategory } from '../../../api/shopCategories'
import { RejectedError } from '../../../api/contracts'
import type { Campaign } from '../../../domain/app'
import { capsOf, withModules } from '../../../domain/modules'
import { liveAccepted } from '../../../config/accepted'
import { moduleErrorText } from '../../../components/campaign/modules'
import { Badge, Banner, Btn, DemoBadge, Empty, Field, Modal, Seg, Skel, SubTabs, Toggle, num, useToast } from '../../../components/ui/kit'
import { PrizePicture } from '../../../features/shop/ShopArt'
import { ShopBody } from '../../../features/shop/ParticipantShop'
import { CATEGORY_LABEL, ordersCsv } from '../../../features/shop/shopLogic'
import '../../../features/shop/shop.css'
import { fmtDate, useDash } from '../ctx'

/** The owner shop API for this campaign, or null when it is not available here. */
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

/** Quick starts for an empty shop (the owner still edits every field before saving). */
const QUICK: { name: string; description: string; points: number; stock: number; category: ShopCategory }[] = [
  { name: 'גלידה', description: 'קופון לגלידה בפעולה הקרובה', points: 40, stock: 30, category: 'treat' },
  { name: 'משחק קופסה', description: '', points: 150, stock: 5, category: 'game' },
  { name: 'ספר לבחירה', description: '', points: 120, stock: 5, category: 'book' },
  { name: 'ערב כיף בסניף', description: '', points: 250, stock: 10, category: 'experience' },
  { name: 'מתנה קטנה', description: '', points: 60, stock: 20, category: 'gift' },
]
const MAX_ORDER_PAGES = 40 // 50 per page: up to 2,000 orders on screen

export function RewardShopModal({ onClose }: { onClose: () => void }) {
  const { c } = useDash()
  return (
    <Modal open onClose={onClose} title="ניהול חנות הפרסים" sub="המשתתפים מממשים בפרסים נקודות שצברו. כל שינוי כאן נשמר מיד." width={820} foot={<Btn variant="ghost" onClick={onClose}>סגירה</Btn>}>
      <RewardShopManager key={c.id} />
    </Modal>
  )
}

type Tab = 'items' | 'deliver' | 'history'

export function RewardShopManager() {
  const { c, setC } = useDash()
  const toast = useToast()
  const shop = ownerShopFor(c)
  const [cat, setCat] = useState<OwnerShopCatalog | null>(null)
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [edit, setEdit] = useState<OwnerShopItemInput | null>(null)
  const [orders, setOrders] = useState<OwnerShopOrder[] | null>(null)
  const [ordersErr, setOrdersErr] = useState<string | null>(null)
  const [partial, setPartial] = useState(false)
  const [tab, setTab] = useState<Tab>('items')
  const [preview, setPreview] = useState(false)
  const [tick, setTick] = useState(0)

  const loadOrders = useCallback(async () => {
    if (!shop) return
    try {
      const all: OwnerShopOrder[] = []
      let after: string | null = null, pages = 0
      do { const r: { orders: OwnerShopOrder[]; nextCursor: string | null } = await shop.shopOrders(c.id, after); all.push(...r.orders); after = r.nextCursor; pages++ } while (after && pages < MAX_ORDER_PAGES)
      setOrders(all); setPartial(!!after); setOrdersErr(null)
    } catch (e) { setOrdersErr(shopErrorText(e)) }
  }, [shop, c.id])

  useEffect(() => {
    if (!shop) return
    let live = true
    setLoadErr(null)
    shop.shopCatalog(c.id).then((x) => live && setCat(x), (e) => live && setLoadErr(shopErrorText(e)))
    void loadOrders()
    return () => { live = false }
  }, [shop, c.id, loadOrders, tick])

  // orders keep coming while this screen is open: the delivery tab reads them again when opened
  const pick = (t: Tab) => { setTab(t); if (t === 'deliver') void loadOrders() }

  if (!shop) return <Banner tone="info"><Store size={14} /> חנות הפרסים עוד לא פתוחה. היא תופיע כאן כשתהיה מוכנה.</Banner>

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

  const saveItem = async (input: OwnerShopItemInput, quiet?: string) => {
    if (!cat) return false
    setBusy(true)
    try {
      let version = cat.version
      // The server keeps items under a shop row; the first save creates that row closed (nothing opens by itself).
      if (version === 0) { const x = await shop.shopToggle(c.id, false, 0); version = x.version; setCat(x) }
      const items = await shop.shopSaveItem(c.id, input)
      setCat((x) => (x ? { ...x, version, items } : x))
      setEdit(null)
      toast(quiet ?? (input.version === 0 ? 'הפרס נוסף' : 'הפרס נשמר'), 'info')
      return true
    } catch (e) { toast(shopErrorText(e), 'err'); return false } finally { setBusy(false) }
  }

  const resolve = async (o: OwnerShopOrder, state: 'FULFILLED' | 'CANCELLED') => {
    setBusy(true)
    try {
      await shop.shopResolve(c.id, o.id, state)
      setOrders((l) => l?.map((x) => (x.id === o.id ? { ...x, state } : x)) ?? l)
      toast(state === 'FULFILLED' ? `${o.itemName} סומן כנמסר ל${o.alias}` : `ההזמנה בוטלה: ${count(o.points, 'נקודה אחת חזרה', 'נקודות חזרו')} ליתרה של ${o.alias}`, 'info')
    } catch (e) { toast(shopErrorText(e), 'err'); setBusy(false); return }
    // stock changed on cancel: re-read the catalog. The cancel already succeeded; a failed re-read keeps the old numbers.
    try { if (state === 'CANCELLED') setCat(await shop.shopCatalog(c.id)) } catch { /* keep the shown catalog */ } finally { setBusy(false) }
  }

  const waiting = (orders ?? []).filter((o) => o.state === 'RESERVED').sort((a, b) => a.at.localeCompare(b.at))
  const done = (orders ?? []).filter((o) => o.state !== 'RESERVED').sort((a, b) => b.at.localeCompare(a.at))

  // Preview of the participant screen, inline (a second dialog over this one would fight it for focus and Escape).
  if (preview && cat) return (
    <div className="ui-stack os">
      <div className="os__top"><b>תצוגה כמשתתף{cat.enabled ? '' : ' (החנות סגורה כרגע: המשתתפים לא רואים אותה)'}</b><Btn size="sm" variant="dark" onClick={() => setPreview(false)}>חזרה לניהול</Btn></div>
      <ShopBody c={c} preview={previewView(cat)} />
    </div>
  )

  return (
    <div className="ui-stack os">
      {c.demo && <p className="md-demo-note"><DemoBadge /> הדגמה: הפרסים וההזמנות לדוגמה (כולל שמות המשתתפים) נשמרים בדפדפן הזה בלבד.</p>}
      <Banner tone="info">{SHOP_RANK_NOTE}</Banner>
      {loadErr ? <Banner tone="warn" action={<Btn size="sm" variant="ghost" onClick={() => setTick((t) => t + 1)}>לנסות שוב</Btn>}>{loadErr}</Banner> : !cat ? <Skel h={120} /> : (
        <>
          <section className="tm rs__open" aria-labelledby="rs-open">
            <div className="rs__row">
              <h3 id="rs-open"><Store size={17} /> החנות {cat.enabled ? 'פתוחה' : 'סגורה'}</h3>
              <Toggle checked={cat.enabled} disabled={busy} label="חנות פתוחה למשתתפים" onChange={toggle} />
            </div>
            <p className="tm__d">{cat.enabled ? 'המשתתפים רואים את החנות בדף הקמפיין ויכולים לממש פרסים פעילים.' : 'כשהחנות סגורה, המשתתפים לא רואים אותה. אפשר להכין את הפרסים מראש.'}</p>
            <div className="tm__acts"><Btn size="sm" variant="soft" onClick={() => setPreview(true)} disabled={!cat.items.some((i) => i.active)}><Eye /> תצוגה כמשתתף</Btn></div>
          </section>

          <SubTabs<Tab> label="חנות הפרסים" value={tab} onChange={pick} items={[
            { id: 'items', label: `פרסים (${cat.items.length})` },
            { id: 'deliver', label: orders ? `למסירה (${waiting.length})` : 'למסירה' },
            { id: 'history', label: 'היסטוריה' },
          ]} />

          {tab === 'items' && (
            <section className="tm" aria-labelledby="rs-items" role="tabpanel">
              <div className="rs__row">
                <h3 id="rs-items">פרסים <small className="num">({cat.items.length}/50)</small></h3>
                {!edit && cat.items.length < 50 && <Btn size="sm" variant="ghost" onClick={() => setEdit(blank())}><Plus /> פרס חדש</Btn>}
              </div>
              {edit && <ItemForm key={edit.id} value={edit} categories={!!cat.categories} shop={shop} campaignId={c.id} current={cat.items.find((i) => i.id === edit.id)} busy={busy} onCancel={() => setEdit(null)} onSave={(v) => void saveItem(v)} />}
              {!cat.items.length && !edit ? (
                <>
                  <p className="tm__d">עוד אין פרסים. בוחרים פרס, קובעים כמה נקודות הוא עולה וכמה יחידות יש. אפשר להתחיל מאחת ההצעות:</p>
                  <div className="os__quick" role="group" aria-label="הצעות לפרס ראשון">
                    {QUICK.map((q) => <button key={q.name} type="button" className="ui-chip" onClick={() => setEdit({ ...blank(), name: q.name, description: q.description, points: q.points, stock: q.stock, ...(cat.categories ? { category: q.category } : {}) })}>+ {q.name}</button>)}
                  </div>
                </>
              ) : (
                <ul className="os__grid">
                  {cat.items.map((i) => (
                    <li key={i.id} className={`os__item${i.active ? '' : ' is-off'}`}>
                      <span className="shop__thumb"><PrizePicture imageUrl={i.imageUrl} category={i.category} /></span>
                      <div className="os__item-b">
                        <b>{i.name}</b>
                        <div className="os__meta">
                          <Badge tone="ink"><span className="num">{num(i.points)}</span> נק׳</Badge>
                          {i.category && <Badge>{CATEGORY_LABEL[i.category]}</Badge>}
                          {!i.active && <Badge>מוסתר</Badge>}
                          {i.available === 0 && <Badge tone="coral">נגמר</Badge>}
                        </div>
                        <div className="os__stock">
                          <small>נשארו <span className="num">{num(i.available)}</span> מתוך <span className="num">{num(i.stock)}</span>{i.perProfileLimit ? <> · עד <span className="num">{i.perProfileLimit}</span> למשתתף</> : null}</small>
                          <span className="shop__bar" aria-hidden="true"><i style={{ transform: `scaleX(${i.stock ? Math.max(0.02, i.available / i.stock) : 0})` }} /></span>
                        </div>
                      </div>
                      <div className="os__item-a">
                        <Btn size="sm" variant="ghost" disabled={!!edit || busy} onClick={() => setEdit(toInput(i))} aria-label={`עריכה: ${i.name}`}><Pencil /> עריכה</Btn>
                        <Btn size="sm" variant="ghost" disabled={!!edit || busy} onClick={() => void saveItem({ ...toInput(i), active: !i.active }, i.active ? `${i.name} הוסתר מהמשתתפים` : `${i.name} מוצג למשתתפים`)} aria-label={i.active ? `הסתרה: ${i.name}` : `הצגה: ${i.name}`}>{i.active ? <><EyeOff /> הסתרה</> : <><Eye /> הצגה</>}</Btn>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}

      {cat && tab === 'deliver' && (
        <section className="tm" aria-labelledby="rs-deliver" role="tabpanel">
          <h3 id="rs-deliver">ממתינות למסירה</h3>
          <p className="tm__d">מסמנים "נמסר" כשהפרס עבר למשתתף. ביטול מחזיר את הנקודות ליתרת המימוש שלו ואת היחידה למלאי. הדירוג לא משתנה בשום מקרה.</p>
          {ordersErr ? <Banner tone="warn" action={<Btn size="sm" variant="ghost" onClick={() => void loadOrders()}>לנסות שוב</Btn>}>{ordersErr}</Banner> : !orders ? <Skel h={60} /> : !waiting.length ? <Empty icon={<Check />} title="אין מה למסור">כל ההזמנות טופלו. הזמנה חדשה תופיע כאן.</Empty> : (
            <ul className="os__orders">{waiting.map((o) => <OrderRow key={o.id} o={o} busy={busy} onResolve={resolve} />)}</ul>
          )}
        </section>
      )}
      {cat && tab === 'history' && <History orders={done} all={orders} err={ordersErr} partial={partial} name={c.name} />}

    </div>
  )
}

const blank = (): OwnerShopItemInput => ({ id: crypto.randomUUID(), name: '', description: '', points: 50, stock: 10, active: true, perProfileLimit: null, version: 0 })
// Edit keeps the stored picture and category unless the form changes them (undefined = keep).
const toInput = (i: OwnerShopItem): OwnerShopItemInput => ({ id: i.id, name: i.name, description: i.description, points: i.points, stock: i.stock, active: i.active, perProfileLimit: i.perProfileLimit, version: i.version })

/** The participant screen as the owner's preview: active prizes, a sample balance, buying off. */
function previewView(cat: OwnerShopCatalog): ShopView {
  return {
    enabled: true, canBuy: true, wallet: { earned: 100, spent: 0, available: 100, deficit: 0 }, orders: [],
    items: cat.items.filter((i) => i.active).map((i) => ({ id: i.id, name: i.name, description: i.description, points: i.points, available: i.available, version: i.version, stock: i.stock, perProfileLimit: i.perProfileLimit, category: i.category ?? null, ...(i.imageUrl ? { imageUrl: i.imageUrl } : {}) })),
  }
}

function History({ orders, all, err, partial, name }: { orders: OwnerShopOrder[]; all: OwnerShopOrder[] | null; err: string | null; partial: boolean; name: string }) {
  const [f, setF] = useState<'all' | 'FULFILLED' | 'CANCELLED'>('all')
  const shown = f === 'all' ? orders : orders.filter((o) => o.state === f)
  const download = () => {
    if (!all || typeof URL.createObjectURL !== 'function') return
    const url = URL.createObjectURL(new Blob([ordersCsv(all)], { type: 'text/csv;charset=utf-8' })), a = document.createElement('a')
    a.href = url; a.download = `הזמנות-חנות-${name.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 40)}.csv`
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return (
    <section className="tm" aria-labelledby="rs-hist" role="tabpanel">
      <div className="os__filter">
        <h3 id="rs-hist">היסטוריה</h3>
        <Btn size="sm" variant="ghost" disabled={!all?.length} onClick={download}><Download /> קובץ CSV של כל ההזמנות</Btn>
      </div>
      {partial && <p className="tm__d">מוצגות 2,000 ההזמנות הראשונות.</p>}
      <Seg label="סינון ההיסטוריה" value={f} onChange={setF} items={[{ id: 'all', label: 'הכול' }, { id: 'FULFILLED', label: 'נמסרו' }, { id: 'CANCELLED', label: 'בוטלו' }]} />
      {err ? <Banner tone="warn">{err}</Banner> : !all ? <Skel h={60} /> : !shown.length ? <p className="tm__d">אין עדיין הזמנות שטופלו.</p> : (
        <ul className="os__orders">
          {shown.map((o) => (
            <li key={o.id} className="os__order">
              <div><b>{o.alias} · {o.itemName}</b><small><span className="num">{num(o.points)}</span> נקודות · הוזמן {fmtDate(o.at)}</small></div>
              <Badge tone={STATE[o.state].tone}>{STATE[o.state].t}</Badge>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function OrderRow({ o, busy, onResolve }: { o: OwnerShopOrder; busy: boolean; onResolve: (o: OwnerShopOrder, s: 'FULFILLED' | 'CANCELLED') => void }) {
  const [sure, setSure] = useState(false)
  return (
    <li className="os__order">
      <div>
        <b>{o.alias} · {o.itemName}</b>
        <small><span className="num">{num(o.points)}</span> נקודות · הוזמן {fmtDate(o.at)}</small>
      </div>
      {sure ? (
        <div className="rs__acts" role="group" aria-label={`ביטול ההזמנה של ${o.alias}`}>
          <span className="tm__d">לבטל? <span className="num">{num(o.points)}</span> נקודות יחזרו ל{o.alias}.</span>
          <Btn size="sm" variant="ghost" disabled={busy} onClick={() => setSure(false)}>לא</Btn>
          <Btn size="sm" variant="dark" busy={busy} onClick={() => onResolve(o, 'CANCELLED')}>כן, לבטל</Btn>
        </div>
      ) : (
        <div className="rs__acts">
          <Btn size="sm" variant="ghost" disabled={busy} onClick={() => setSure(true)} aria-label={`ביטול ההזמנה של ${o.alias}`}><X /> ביטול</Btn>
          <Btn size="sm" variant="dark" busy={busy} onClick={() => onResolve(o, 'FULFILLED')} aria-label={`סימון ההזמנה של ${o.alias} כנמסרה`}><Check /> נמסר</Btn>
        </div>
      )}
    </li>
  )
}

function ItemForm({ value, categories, shop, campaignId, current, busy, onSave, onCancel }: { value: OwnerShopItemInput; categories: boolean; shop: OwnerShopApi; campaignId: string; current?: OwnerShopItem; busy: boolean; onSave: (v: OwnerShopItemInput) => void; onCancel: () => void }) {
  const toast = useToast()
  const [v, setV] = useState(value)
  const [limit, setLimit] = useState(value.perProfileLimit ? String(value.perProfileLimit) : '')
  const [category, setCategory] = useState<ShopCategory | ''>(value.category ?? current?.category ?? '')
  // undefined = keep the stored picture; null = remove it; a ShopImage = the newly uploaded one
  const [img, setImg] = useState<ShopImage | null | undefined>(undefined)
  const [uploading, setUploading] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLFormElement>(null)
  useEffect(() => { box.current?.scrollIntoView?.({ block: 'nearest' }); box.current?.querySelector<HTMLInputElement>('input.ui-input')?.focus() }, [])
  const intOf = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : NaN)
  const next: OwnerShopItemInput = {
    ...v, perProfileLimit: limit.trim() ? intOf(limit) : null,
    ...(categories && (category || null) !== (current?.category ?? null) ? { category: category || null } : {}),
    ...(img !== undefined ? { imageRequestId: img ? img.requestId : null } : {}),
  }
  const err = shopItemInputError(next)
  const touched = v.name !== value.name || v.description !== value.description
  const shownUrl = img === undefined ? current?.imageUrl : img?.url
  const pick = async (f: File | undefined) => {
    if (!f || !shop.shopUploadImage) return
    setUploading(true)
    try { setImg(await shop.shopUploadImage(campaignId, f)) } catch (e) { toast(shopErrorText(e), 'err') } finally { setUploading(false); if (file.current) file.current.value = '' }
  }
  const title = value.version === 0 ? 'פרס חדש' : `עריכת ${value.name}`
  const cats = useMemo(() => SHOP_CATEGORIES.map((k) => ({ k, t: CATEGORY_LABEL[k] })), [])
  return (
    <form ref={box} className="os__form" onSubmit={(e) => { e.preventDefault(); if (!err) onSave(next) }} aria-label={title}>
      <b>{title}</b>
      <div className="os__img">
        <span className="shop__thumb"><PrizePicture imageUrl={shownUrl} category={(category || null) as ShopCategory | null} /></span>
        {shop.shopUploadImage ? (
          <div className="os__img-acts">
            <input ref={file} className="os__file" type="file" accept="image/png,image/jpeg,image/webp" tabIndex={-1} aria-hidden="true" onChange={(e) => void pick(e.target.files?.[0])} />
            <Btn size="sm" variant="soft" busy={uploading} onClick={() => file.current?.click()}><ImagePlus /> {shownUrl ? 'החלפת תמונה' : 'העלאת תמונה'}</Btn>
            {shownUrl && <Btn size="sm" variant="ghost" onClick={() => setImg(null)}><Trash2 /> בלי תמונה</Btn>}
            <small className="tm__d">{shownUrl ? 'התמונה תוצג לכל מי שנכנס לחנות.' : 'בלי תמונה מוצג איור לפי הקטגוריה.'}</small>
          </div>
        ) : <small className="tm__d">{categories ? 'מוצג איור לפי הקטגוריה.' : 'מוצג איור של מתנה.'}</small>}
      </div>
      <Field label="שם הפרס">{(id) => <input id={id} className="ui-input" value={v.name} maxLength={100} onChange={(e) => setV({ ...v, name: e.target.value })} />}</Field>
      <Field label="תיאור קצר (לא חובה)">{(id) => <input id={id} className="ui-input" value={v.description} maxLength={300} onChange={(e) => setV({ ...v, description: e.target.value })} />}</Field>
      {categories && (
        <Field label="קטגוריה">{(id) => (
          <select id={id} className="ui-input ui-select" value={category} onChange={(e) => setCategory(e.target.value as ShopCategory | '')}>
            <option value="">בלי קטגוריה</option>
            {cats.map((x) => <option key={x.k} value={x.k}>{x.t}</option>)}
          </select>
        )}</Field>
      )}
      <div className="ui-grid-2">
        <Field label="מחיר בנקודות">{(id) => <input id={id} className="ui-input" type="number" inputMode="numeric" min={1} value={Number.isFinite(v.points) ? v.points : ''} onChange={(e) => setV({ ...v, points: intOf(e.target.value) })} />}</Field>
        <Field label="כמות במלאי">{(id) => <input id={id} className="ui-input" type="number" inputMode="numeric" min={0} max={10000} value={Number.isFinite(v.stock) ? v.stock : ''} onChange={(e) => setV({ ...v, stock: intOf(e.target.value) })} />}</Field>
      </div>
      <Field label="עד כמה למשתתף" hint="ריק = בלי מגבלה. 1 עד 100.">{(id, d) => <input id={id} aria-describedby={d} className="ui-input" type="number" inputMode="numeric" min={1} max={100} value={limit} onChange={(e) => setLimit(e.target.value)} />}</Field>
      <label className="rs__check"><input type="checkbox" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} /> מוצג למשתתפים</label>
      {value.version > 0 && <p className="tm__d">שינוי מחיר נכנס מיד. מי שכבר פתח את הפרס יתבקש לאשר מחדש. הזמנות קיימות נשמרות במחיר שלהן.</p>}
      {err && (touched || value.version > 0) && <p className="tm__err" role="alert">{err}</p>}
      <div className="tm__acts">
        <Btn type="button" variant="ghost" size="sm" disabled={busy} onClick={onCancel}>ביטול</Btn>
        <Btn type="submit" variant="dark" size="sm" busy={busy} disabled={!!err || uploading}>{value.version === 0 ? 'הוספה' : 'שמירה'}</Btn>
      </div>
    </form>
  )
}
