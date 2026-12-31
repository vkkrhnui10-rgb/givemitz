/** The teaser a campaign sends out before it opens, drawn in type: for the two sample cards. */
export function Teaser({ kind }: { kind: 'school' | 'day' }) {
  const school = kind === 'school'
  return (
    <div className={`tsr tsr--${kind}`} aria-hidden="true">
      <span className="tsr__soon">{school ? 'ביום ראשון בבוקר' : 'עוד מעט בעיר שלכם'}</span>
      <p>{school ? 'משהו גדול' : 'יום אחד.'}<b>{school ? 'מגיע לבית הספר' : 'כל העיר.'}</b></p>
      {school
        ? <span className="tsr__boxes">{['ימים', 'שעות', 'דקות'].map((x) => <i key={x}><b>?</b>{x}</i>)}</span>
        : <span className="tsr__goal"><i /><em>כמה מעשים טובים נגיע?</em></span>}
    </div>
  )
}
