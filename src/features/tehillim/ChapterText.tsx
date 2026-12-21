import { gem, useChapter } from './store'

/** One chapter of tehillim, with verse numbers. The book loads on first use; until then a short line keeps the place. */
export function ChapterText({ n }: { n: number }) {
  const verses = useChapter(n)
  if (!verses) return <p className="th__text th__text--wait" aria-busy="true">טוען את הפרק…</p>
  return <p className="th__text" dir="rtl" lang="he">{verses.map((v, i) => <span key={i}><span className="th__v">{gem(i + 1)}</span>{v} </span>)}</p>
}
