import { describe, expect, it } from 'vitest'
import { csvCell, toCsv } from '../src/lib/csv'

describe('csv export', () => {
  it('neutralises spreadsheet formulas but keeps plain negative numbers', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`)
    expect(csvCell('+972')).toBe("'+972")
    expect(csvCell('@me')).toBe("'@me")
    expect(csvCell('-5')).toBe('-5')
    expect(csvCell(-5)).toBe('-5')
  })
  it('quotes commas, quotes and newlines; starts with a BOM and uses CRLF', () => {
    const s = toCsv(['שם', 'נקודות'], [['נועה, כהן', 10], ['דני "הגדול"', 5]])
    expect(s.startsWith('﻿')).toBe(true)
    expect(s).toBe('﻿שם,נקודות\r\n"נועה, כהן",10\r\n"דני ""הגדול""",5\r\n')
  })
})
