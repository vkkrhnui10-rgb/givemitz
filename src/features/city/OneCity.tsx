/** A city campaign is one campaign: the schools and branches are its groups. This asks the two things that make it a city's, and opens the
 *  ordinary wizard already filled. */
import { useState } from 'react'
import { Btn, Field } from '../../components/ui/kit'
import { MAX_GROUPS, MAX_NAME } from '../../domain/groupsImport'
import { seedWizard } from '../../lib/seedWizard'
import { go } from '../../lib/router'

/** One name on each line. A comma stays part of the name; a name that is too long, or written twice, is said out loud and never cut or merged. */
function readUnits(text: string): { units: string[]; long: string[]; twice: string[] } {
  const all = text.split(/\n/).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean)
  const units = [...new Set(all)]
  return { units, long: units.filter((x) => x.length > MAX_NAME), twice: units.filter((x) => all.filter((y) => y === x).length > 1) }
}

export function OneCity({ cityName = '' }: { cityName?: string }) {
  const [city, setCity] = useState(cityName)
  const [text, setText] = useState('')
  const { units, long, twice } = readUnits(text)
  const over = units.length > MAX_GROUPS
  const bad = over ? `כתבתם ${units.length}. אפשר עד ${MAX_GROUPS}.` : long.length ? `שם של מוסד יכול להיות עד ${MAX_NAME} תווים. קצרו את: ${long.join(' · ')}`
    : twice.length ? `כתוב פעמיים: ${twice.join(' · ')}. אם אלה שני מוסדות שונים, הוסיפו משהו שמבדיל ביניהם.` : undefined
  const open = () => {
    seedWizard({ orgKind: 'community', name: city.trim() ? `${city.trim()} עושה טוב` : '', groups: units, competition: 'group' })
    go('#/start')
  }
  return (
    <form className="ui-stack" onSubmit={(e) => { e.preventDefault(); if (!bad && units.length >= 2) open() }}>
      <Field label="שם העיר או המועצה">{(id) => <input id={id} className="ui-input" maxLength={30} value={city} onChange={(e) => setCity(e.target.value)} />}</Field>
      <Field label="בתי הספר והסניפים, כל אחד בשורה" hint={`לפחות שניים, עד ${MAX_GROUPS}. אפשר לשנות אחר כך.`} error={bad}>
        {(id, d) => <textarea id={id} aria-describedby={d} className="ui-input ui-textarea" rows={6} value={text} onChange={(e) => setText(e.target.value)} />}
      </Field>
      <Btn size="lg" type="submit" disabled={!!bad || units.length < 2}>להמשיך לפתיחת הקמפיין</Btn>
    </form>
  )
}
