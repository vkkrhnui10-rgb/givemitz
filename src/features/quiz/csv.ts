/**
 * Question import from CSV (Excel: "Save as" CSV UTF-8). One question per row:
 *   question, answer 1, answer 2, [answer 3..6], correct (1-6, or "1;3" for several), [seconds], [explanation]
 * A first row whose correct column is not a number is treated as headers. Every row is checked; bad rows are reported, not guessed.
 */
import { LIMITS, qid, type Question } from './engine'

export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cell = '', q = false
  const t = text.replace(/^﻿/, '')
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { cell += '"'; i++ } else q = false } else cell += ch; continue }
    if (ch === '"') q = true
    else if (ch === ',' || ch === '\t') { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = '' }
    else cell += ch
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some(Boolean))
}

export function questionsFromCsv(text: string): { questions: Question[]; errors: string[] } {
  const rows = parseCsv(text)
  const out: Question[] = [], errors: string[] = []
  rows.forEach((r, i) => {
    const cells = r.filter((_, j) => j < 10)
    // find the "correct" column: the last cell made of 1-6 digits (and ;), after at least question + 2 answers
    let k = -1
    for (let j = cells.length - 1; j >= 3; j--) if (/^[1-6](;[1-6])*$/.test(cells[j])) { k = j; break }
    if (k < 0) { if (i > 0) errors.push(`שורה ${i + 1}: לא נמצאה עמודת תשובה נכונה (1 עד 6).`); return }
    const text = cells[0], answers = cells.slice(1, k).filter(Boolean)
    const correctIdx = [...new Set(cells[k].split(';').map(Number))]
    const sec = Number(cells[k + 1]) || 20, explanation = cells[k + 2] || undefined
    if (!text || answers.length < 2 || answers.length > LIMITS.maxOptions) { errors.push(`שורה ${i + 1}: צריך שאלה ו-2 עד 6 תשובות.`); return }
    if (correctIdx.some((n) => n > answers.length)) { errors.push(`שורה ${i + 1}: התשובה הנכונה לא קיימת.`); return }
    const tf = answers.length === 2 && /^נכון$/.test(answers[0]) && /^לא נכון$/.test(answers[1])
    out.push({
      id: qid(), kind: correctIdx.length > 1 ? 'multi' : tf ? 'truefalse' : 'single', text: text.slice(0, LIMITS.question),
      options: answers.map((a, j) => ({ id: `o${j + 1}`, text: a.slice(0, LIMITS.option) })), correct: correctIdx.map((n) => `o${n}`),
      timeSec: Math.min(Math.max(Math.round(sec), LIMITS.minTime), LIMITS.maxTime), points: 'standard', ...(explanation ? { explanation: explanation.slice(0, LIMITS.explanation) } : {}),
    })
  })
  return { questions: out, errors }
}
