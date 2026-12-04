/**
 * CSV for Excel / Google Sheets: UTF-8 BOM (Hebrew opens correctly in Excel), CRLF, RFC 4180 quoting,
 * and spreadsheet-formula protection (a cell starting with = + - @ tab or CR is prefixed with ').
 */
export function csvCell(v: unknown): string {
  let s = v == null ? '' : String(v)
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
export function toCsv(head: string[], rows: unknown[][]): string {
  return '﻿' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
}
export function downloadCsv(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url; a.download = `${name.replace(/[^\p{L}\p{N} _.-]/gu, '').trim() || 'givemitz'}.csv`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
