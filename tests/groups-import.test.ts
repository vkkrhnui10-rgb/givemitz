import { describe, expect, it } from 'vitest'
import { previewGroups } from '../src/domain/groupsImport'

describe('group import', () => {
  it('reads a pasted Excel column with header, dedups against existing and within the list', () => {
    const p = previewGroups('﻿שם קבוצה\nאריות\nנמרים\t12\n  אריות \nאש\n"צבאים, ""הקטנים"""\n\n', ['אש'])
    expect(p.add).toEqual(['אריות', 'נמרים', 'צבאים, "הקטנים"'])
    expect(p.dup).toEqual(['אריות', 'אש'])
  })
  it('flags names over 20 characters and stops at 12 groups total', () => {
    const many = Array.from({ length: 14 }, (_, i) => `קבוצה ${i + 1}`).join('\n') + '\n' + 'א'.repeat(21)
    const p = previewGroups(many, ['קיימת'])
    expect(p.add).toHaveLength(11)
    expect(p.over).toHaveLength(3)
    expect(p.long).toHaveLength(1)
  })
})
