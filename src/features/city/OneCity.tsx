/** A city campaign is one campaign: the schools and branches are its groups. This asks the two things that make it a city's, and opens the
 *  ordinary wizard already filled. */
import { useState } from 'react'
import { Btn, Field } from '../../components/ui/kit'
import { MAX_GROUPS } from '../../domain/groupsImport'
import { seedWizard } from '../../lib/seedWizard'
import { go } from '../../lib/router'

export const unitLines = (text: string) => [...new Set(text.split(/[\n,]/).map((x) => x.trim().slice(0, 30)).filter(Boolean))]

export function OneCity({ cityName = '' }: { cityName?: string }) {
  const [city, setCity] = useState(cityName)
  const [text, setText] = useState('')
  const units = unitLines(text)
  const over = units.length > MAX_GROUPS
  const open = () => {
    seedWizard({ orgKind: 'community', name: city.trim() ? `${city.trim()} עושה טוב` : '', groups: units, competition: 'group' })
    go('#/start')
  }
  return (
    <form className="ui-stack" onSubmit={(e) => { e.preventDefault(); if (!over && units.length >= 2) open() }}>
      <Field label="שם העיר או המועצה">{(id) => <input id={id} className="ui-input" maxLength={30} value={city} onChange={(e) => setCity(e.target.value)} />}</Field>
      <Field label="בתי הספר והסניפים, כל אחד בשורה" hint={`לפחות שניים, עד ${MAX_GROUPS}. אפשר לשנות אחר כך.`} error={over ? `כתבתם ${units.length}. אפשר עד ${MAX_GROUPS}.` : undefined}>
        {(id, d) => <textarea id={id} aria-describedby={d} className="ui-input ui-textarea" rows={6} value={text} onChange={(e) => setText(e.target.value)} />}
      </Field>
      <Btn size="lg" type="submit" disabled={over || units.length < 2}>להמשיך לפתיחת המבצע</Btn>
    </form>
  )
}
