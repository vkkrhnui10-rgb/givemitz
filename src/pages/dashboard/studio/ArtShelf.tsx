/** The studio's library of backgrounds and drawings, by subject. A file the build could not bring simply does not show. */
import { useState } from 'react'
import list from '../../../domain/studioArt.json'
import './artshelf.css'

export interface Art { id: string; kind: 'bg' | 'el'; cat: string; w: number; h: number; tone?: 'light' | 'dark' }
const ART = list as Art[]
/** Library pictures, and the few photos that designs bring with them (`ph-`), which live in the repository. */
export const artUrl = (id: string) => `/studio-${id.startsWith('ph-') ? 'photos' : 'art'}/${id}.webp`
const CATS: Record<Art['kind'], [string, string][]> = {
  bg: [['soft', 'עדינים'], ['color', 'צבעוניים'], ['pattern', 'דוגמאות'], ['party', 'חגיגה'], ['theme', 'נושאים']],
  el: [['hanuka', 'חנוכה'], ['tishrei', 'תשרי'], ['winter', 'חורף'], ['party', 'מסיבה'], ['fun', 'דמויות']],
}

export function ArtShelf({ kind, onPick }: { kind: Art['kind']; onPick: (a: Art) => void }) {
  const [cat, setCat] = useState(CATS[kind][0][0])
  const [gone, setGone] = useState<Set<string>>(new Set())
  const shown = ART.filter((a) => a.kind === kind && a.cat === cat && !gone.has(a.id))
  const name = kind === 'bg' ? 'רקע' : 'איור'
  return (
    <div className="art">
      <h3 className="cv-h">{kind === 'bg' ? 'ספריית רקעים' : 'איורים'}</h3>
      <div className="art__cats" role="group" aria-label={kind === 'bg' ? 'סוג רקע' : 'נושא האיורים'}>
        {CATS[kind].map(([id, t]) => <button key={id} type="button" aria-pressed={cat === id} onClick={() => setCat(id)}>{t}</button>)}
      </div>
      <div className={`art__grid art__grid--${kind}`}>
        {shown.map((a, i) => (
          <button key={a.id} type="button" aria-label={`${name} ${i + 1}`} onClick={() => onPick(a)}>
            <img alt="" src={`/studio-art/${a.id}-t.webp`} loading="lazy" onError={() => setGone((s) => new Set(s).add(a.id))} />
          </button>
        ))}
      </div>
      {shown.length === 0 && <p className="cv-hint">התמונות של הקבוצה הזו עוד לא זמינות.</p>}
    </div>
  )
}
