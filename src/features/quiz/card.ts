/** A personal achievement card (PNG, drawn on this device; nothing uploaded). */
import { createElement } from 'react'

export interface CardData { name: string; avatar: string; quiz: string; campaign: string; score: number; correct: number; total: number; rank: number | null; achievements: string[] }

export async function drawCard(d: CardData): Promise<HTMLCanvasElement> {
  const [{ renderToStaticMarkup }, { Avatar }] = await Promise.all([import('react-dom/server'), import('./avatars')])
  const W = 1080, H = 1350
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H
  const x = cv.getContext('2d')!
  const g = x.createRadialGradient(W / 2, 0, 100, W / 2, 300, 1300)
  g.addColorStop(0, '#2a1f5c'); g.addColorStop(1, '#17132e')
  x.fillStyle = g; x.fillRect(0, 0, W, H)
  const font = getComputedStyle(document.body).fontFamily || 'sans-serif'
  x.direction = 'rtl'; x.textAlign = 'center'; x.fillStyle = '#ffffff'
  const svg = renderToStaticMarkup(createElement(Avatar, { a: d.avatar, size: 360 })).replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')
  const img = new Image()
  await new Promise<void>((res) => { img.onload = () => res(); img.onerror = () => res(); img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` })
  x.drawImage(img, W / 2 - 180, 150, 360, 360)
  x.font = `700 44px ${font}`; x.globalAlpha = 0.8; x.fillText(d.campaign, W / 2, 90); x.globalAlpha = 1
  x.font = `800 84px ${font}`; x.fillText(d.name, W / 2, 610)
  x.font = `600 46px ${font}`; x.fillText(d.quiz, W / 2, 690)
  const stat = (label: string, value: string, cx: number) => { x.font = `800 88px ${font}`; x.fillStyle = '#ffd84d'; x.fillText(value, cx, 860); x.font = `600 34px ${font}`; x.fillStyle = '#ffffff'; x.fillText(label, cx, 910) }
  stat('נקודות', d.score.toLocaleString('he-IL'), W * 0.78)
  stat('נכונות', d.total ? `${d.correct}/${d.total}` : String(d.correct), W / 2)
  stat('מקום', d.rank ? String(d.rank) : '—', W * 0.22)
  x.font = `600 38px ${font}`
  d.achievements.slice(0, 3).forEach((a, i) => x.fillText(a, W / 2, 1020 + i * 64))
  x.globalAlpha = 0.7; x.font = `600 32px ${font}`; x.fillText('GiveMitz Live', W / 2, H - 50); x.globalAlpha = 1
  return cv
}
export async function downloadCard(d: CardData) {
  const cv = await drawCard(d)
  const a = document.createElement('a')
  a.download = `${d.name}-${d.quiz}.png`.replace(/[^\p{L}\p{N} ._-]/gu, '')
  a.href = cv.toDataURL('image/png')
  a.click()
}
