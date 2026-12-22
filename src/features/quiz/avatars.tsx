/**
 * Original GiveMitz Live characters, drawn as small inline SVG (no images to download, no per-player generation).
 * A character is "kind.color.accessory", e.g. "fox.2.4". The choice is cosmetic: it never changes who the participant is.
 */
import { createContext, memo, useContext } from 'react'
/** Characters in the campaign lists are the manager's choice (add-on 'avatars'); by default nothing is drawn. */
export const AvatarsOn = createContext(false)

export const KINDS = ['fox', 'cat', 'bear', 'owl', 'frog', 'penguin', 'bunny', 'robot', 'blob', 'monster', 'alien', 'star'] as const
export type Kind = (typeof KINDS)[number]
export const KIND_LABEL: Record<Kind, string> = { fox: 'שועל', cat: 'חתול', bear: 'דוב', owl: 'ינשוף', frog: 'צפרדע', penguin: 'פינגווין', bunny: 'ארנב', robot: 'רובוט', blob: 'בלובי', monster: 'מפלצון', alien: 'חייזרון', star: 'כוכבון' }
// character palettes live here (SVG artwork, not UI colour): main, dark, light
export const PALETTE: [string, string, string][] = [
  ['#ff8a3d', '#c8541a', '#ffd9bd'], ['#5b8def', '#2f5fc4', '#d4e2ff'], ['#3cc37c', '#1f8a52', '#c9f2db'], ['#b26ef0', '#7a3cc0', '#ead8ff'],
  ['#ffcc33', '#c99400', '#fff1c2'], ['#ff5d7a', '#c42e4b', '#ffd3dc'], ['#2ec4c4', '#168a8a', '#c6f2f2'], ['#8a8f9e', '#4f5464', '#e3e5ea'],
]
export const ACCESSORIES = ['none', 'cap', 'crown', 'glasses', 'headphones', 'bow', 'kippah', 'party'] as const
export const ACC_LABEL = ['בלי', 'כובע', 'כתר', 'משקפיים', 'אוזניות', 'פפיון', 'כיפה', 'כובע מסיבה']

export function parseAvatar(a: string): { kind: Kind; color: number; acc: number } {
  const [k, c, x] = (a || '').split('.')
  const kind = (KINDS as readonly string[]).includes(k) ? (k as Kind) : 'blob'
  const color = Math.min(Math.max(Number(c) || 0, 0), PALETTE.length - 1)
  const acc = Math.min(Math.max(Number(x) || 0, 0), ACCESSORIES.length - 1)
  return { kind, color, acc }
}
export const avatarString = (kind: Kind, color: number, acc: number) => `${kind}.${color}.${acc}`
export const randomAvatar = () => avatarString(KINDS[Math.floor(Math.random() * KINDS.length)], Math.floor(Math.random() * PALETTE.length), Math.floor(Math.random() * 3) === 0 ? Math.floor(Math.random() * ACCESSORIES.length) : 0)
export const validAvatar = (a: string) => /^[a-z]{3,8}\.[0-7]\.[0-7]$/.test(a) && (KINDS as readonly string[]).includes(a.split('.')[0])

export type Mood = 'calm' | 'happy' | 'sad' | 'wow'
/** how the character feels right now; the quiz sets it after a reveal */
const MoodCtx = createContext<Mood>('calm')

const INK = '#1f2530', WHITE = '#ffffff'
const Eyes = ({ y = 50, gap = 14, r = 6 }: { y?: number; gap?: number; r?: number }) => {
  const mood = useContext(MoodCtx)
  if (mood === 'happy') return <g fill="none" stroke={INK} strokeWidth={4} strokeLinecap="round">{[50 - gap, 50 + gap].map((x) => <path key={x} d={`M${x - r - 1} ${y + 3} Q${x} ${y - r - 4} ${x + r + 1} ${y + 3}`} />)}</g>
  const big = mood === 'wow' ? 2 : 0, down = mood === 'sad' ? 2 : 0
  return (
    <g className="av-eyes"><circle cx={50 - gap} cy={y} r={r + 3 + big} fill={WHITE} /><circle cx={50 + gap} cy={y} r={r + 3 + big} fill={WHITE} />
      <circle cx={50 - gap + 1} cy={y + 1 + down} r={r - 1} fill={INK} /><circle cx={50 + gap + 1} cy={y + 1 + down} r={r - 1} fill={INK} />
      <circle cx={50 - gap + 3} cy={y - 2 + down} r={1.6} fill={WHITE} /><circle cx={50 + gap + 3} cy={y - 2 + down} r={1.6} fill={WHITE} /></g>
  )
}
const Smile = ({ y = 66, w = 10 }: { y?: number; w?: number }) => {
  const mood = useContext(MoodCtx)
  if (mood === 'wow') return <ellipse cx={50} cy={y + 4} rx={6} ry={7} fill={INK} />
  if (mood === 'happy') return <path d={`M${50 - w - 1} ${y - 1} H${51 + w} Q50 ${y + 18} ${49 - w} ${y - 1}Z`} fill={INK} stroke={INK} strokeWidth={2.5} strokeLinejoin="round" />
  return <path d={mood === 'sad' ? `M${50 - w} ${y + 6} Q50 ${y - 2} ${50 + w} ${y + 6}` : `M${50 - w} ${y} Q50 ${y + 9} ${50 + w} ${y}`} stroke={INK} strokeWidth={3.5} fill="none" strokeLinecap="round" />
}
const Cheeks = ({ y = 62 }: { y?: number }) => <g opacity={0.35}><ellipse cx={28} cy={y} rx={6} ry={3.5} fill="#ff6b8a" /><ellipse cx={72} cy={y} rx={6} ry={3.5} fill="#ff6b8a" /></g>

function Body({ kind, m, d, l }: { kind: Kind; m: string; d: string; l: string }) {
  switch (kind) {
    case 'fox': return <g><path d="M18 22 L34 40 L22 48Z M82 22 L66 40 L78 48Z" fill={d} /><path d="M50 88 C24 88 14 66 16 50 C18 36 32 28 50 28 C68 28 82 36 84 50 C86 66 76 88 50 88Z" fill={m} /><path d="M50 88 C38 88 30 78 30 70 Q50 60 70 70 C70 78 62 88 50 88Z" fill={l} /><Eyes /><circle cx={50} cy={66} r={4} fill={INK} /><Smile y={72} w={6} /></g>
    case 'cat': return <g><path d="M20 20 L38 34 L22 46Z M80 20 L62 34 L78 46Z" fill={m} /><path d="M24 24 L34 34 L26 40Z M76 24 L66 34 L74 40Z" fill={l} /><ellipse cx={50} cy={58} rx={34} ry={30} fill={m} /><Eyes y={54} /><path d="M46 64 L54 64 L50 69Z" fill="#ff6b8a" /><path d="M50 69 Q44 75 40 71 M50 69 Q56 75 60 71" stroke={INK} strokeWidth={2.5} fill="none" strokeLinecap="round" /><path d="M14 60 L30 62 M14 68 L30 66 M86 60 L70 62 M86 68 L70 66" stroke={d} strokeWidth={2} /></g>
    case 'bear': return <g><circle cx={24} cy={28} r={12} fill={m} /><circle cx={76} cy={28} r={12} fill={m} /><circle cx={24} cy={28} r={6} fill={l} /><circle cx={76} cy={28} r={6} fill={l} /><circle cx={50} cy={56} r={34} fill={m} /><ellipse cx={50} cy={68} rx={15} ry={11} fill={l} /><Eyes y={50} /><ellipse cx={50} cy={63} rx={5} ry={3.5} fill={INK} /><Smile y={70} w={6} /><Cheeks /></g>
    case 'owl': return <g><path d="M18 24 L34 32 L26 44Z M82 24 L66 32 L74 44Z" fill={d} /><ellipse cx={50} cy={58} rx={34} ry={32} fill={m} /><ellipse cx={50} cy={74} rx={20} ry={14} fill={l} /><circle cx={36} cy={50} r={13} fill={l} /><circle cx={64} cy={50} r={13} fill={l} /><Eyes y={50} gap={14} r={7} /><path d="M45 60 L55 60 L50 68Z" fill="#ffb020" /></g>
    case 'frog': return <g><circle cx={32} cy={30} r={14} fill={m} /><circle cx={68} cy={30} r={14} fill={m} /><ellipse cx={50} cy={60} rx={38} ry={28} fill={m} /><ellipse cx={50} cy={70} rx={26} ry={14} fill={l} /><Eyes y={30} gap={18} r={7} /><path d="M30 62 Q50 80 70 62" stroke={INK} strokeWidth={3.5} fill="none" strokeLinecap="round" /><Cheeks y={60} /></g>
    case 'penguin': return <g><ellipse cx={50} cy={56} rx={34} ry={34} fill={INK} /><path d="M50 30 C30 30 24 50 26 62 C28 80 40 88 50 88 C60 88 72 80 74 62 C76 50 70 30 50 30Z" fill={WHITE} /><Eyes y={50} gap={12} r={5} /><path d="M42 60 L58 60 L50 68Z" fill="#ffb020" /><Cheeks y={66} /><rect x={20} y={80} width={60} height={6} rx={3} fill={m} /></g>
    case 'bunny': return <g><ellipse cx={36} cy={20} rx={8} ry={20} fill={m} /><ellipse cx={64} cy={20} rx={8} ry={20} fill={m} /><ellipse cx={36} cy={22} rx={4} ry={14} fill={l} /><ellipse cx={64} cy={22} rx={4} ry={14} fill={l} /><circle cx={50} cy={60} r={30} fill={m} /><Eyes y={56} /><ellipse cx={50} cy={67} rx={4} ry={3} fill="#ff6b8a" /><path d="M46 74 h8" stroke={INK} strokeWidth={3} strokeLinecap="round" /><Cheeks y={68} /></g>
    case 'robot': return <g><path d="M50 10 V22" stroke={d} strokeWidth={4} /><circle cx={50} cy={10} r={5} fill="#ff5d7a" /><rect x={16} y={24} width={68} height={62} rx={16} fill={m} /><rect x={24} y={34} width={52} height={30} rx={10} fill={INK} /><circle cx={38} cy={49} r={6} fill="#5ef2ff" /><circle cx={62} cy={49} r={6} fill="#5ef2ff" /><rect x={34} y={72} width={32} height={6} rx={3} fill={l} /><rect x={8} y={44} width={8} height={16} rx={3} fill={d} /><rect x={84} y={44} width={8} height={16} rx={3} fill={d} /></g>
    case 'blob': return <g><path d="M50 18 C78 18 88 44 86 62 C84 82 68 90 50 90 C30 90 14 82 14 62 C14 40 24 18 50 18Z" fill={m} /><ellipse cx={36} cy={34} rx={8} ry={5} fill={l} opacity={0.7} /><Eyes y={54} /><Smile y={70} w={12} /><Cheeks y={66} /></g>
    case 'monster': return <g><path d="M24 30 L30 12 L38 28 M62 28 L70 12 L76 30" fill={l} stroke={l} strokeWidth={4} strokeLinejoin="round" /><rect x={14} y={26} width={72} height={64} rx={26} fill={m} /><circle cx={50} cy={50} r={14} fill={WHITE} /><circle cx={51} cy={51} r={7} fill={INK} /><circle cx={54} cy={47} r={2} fill={WHITE} /><path d="M32 72 Q50 84 68 72 Z" fill={INK} /><path d="M40 73 L43 78 L46 74 M54 74 L57 78 L60 73" fill={WHITE} /></g>
    case 'alien': return <g><path d="M30 26 L22 10 M70 26 L78 10" stroke={d} strokeWidth={3} /><circle cx={22} cy={10} r={4} fill={l} /><circle cx={78} cy={10} r={4} fill={l} /><path d="M50 22 C78 22 88 42 84 60 C80 78 64 90 50 90 C36 90 20 78 16 60 C12 42 22 22 50 22Z" fill={m} /><ellipse cx={36} cy={54} rx={10} ry={13} fill={INK} transform="rotate(-18 36 54)" /><ellipse cx={64} cy={54} rx={10} ry={13} fill={INK} transform="rotate(18 64 54)" /><circle cx={38} cy={49} r={3} fill={WHITE} /><circle cx={66} cy={49} r={3} fill={WHITE} /><Smile y={74} w={7} /></g>
    case 'star': return <g><path d="M50 8 L61 36 L92 38 L68 58 L76 88 L50 72 L24 88 L32 58 L8 38 L39 36Z" fill={m} stroke={d} strokeWidth={3} strokeLinejoin="round" /><Eyes y={50} gap={10} r={4.5} /><Smile y={62} w={7} /><Cheeks y={58} /></g>
  }
}
function Acc({ acc, m, d }: { acc: number; m: string; d: string }) {
  switch (ACCESSORIES[acc]) {
    case 'cap': return <g><path d="M24 30 C26 14 74 14 76 30Z" fill={d} /><rect x={50} y={26} width={34} height={6} rx={3} fill={d} /></g>
    case 'crown': return <path d="M28 26 L32 8 L42 20 L50 4 L58 20 L68 8 L72 26Z" fill="#ffcc33" stroke="#c99400" strokeWidth={2} strokeLinejoin="round" />
    case 'glasses': return <g fill="none" stroke={INK} strokeWidth={3}><circle cx={36} cy={52} r={11} /><circle cx={64} cy={52} r={11} /><path d="M47 52 h6" /></g>
    case 'headphones': return <g><path d="M16 56 C16 20 84 20 84 56" fill="none" stroke={INK} strokeWidth={5} /><rect x={8} y={50} width={14} height={22} rx={6} fill={d} /><rect x={78} y={50} width={14} height={22} rx={6} fill={d} /></g>
    case 'bow': return <g><path d="M50 88 L36 80 L36 96Z M50 88 L64 80 L64 96Z" fill="#ff5d7a" /><circle cx={50} cy={88} r={4} fill="#c42e4b" /></g>
    case 'kippah': return <path d="M34 26 C38 16 62 16 66 26 Z" fill={m === '#1f2530' ? '#5b8def' : INK} />
    case 'party': return <g><path d="M38 28 L50 0 L62 28Z" fill="#b26ef0" /><circle cx={50} cy={1} r={4} fill="#ffcc33" /><path d="M42 20 L58 20" stroke="#ffcc33" strokeWidth={3} /></g>
    default: return null
  }
}

/** The character's main colour (the lane it runs in on the race board). */
export const avatarColor = (a: string) => PALETTE[parseAvatar(a).color][0]

/** One character. Decorative unless a label is given (screen readers hear the player's name next to it anyway). */
export const Avatar = memo(function Avatar({ a, size = 56, label, className, mood = 'calm' }: { a: string; size?: number; label?: string; className?: string; mood?: Mood }) {
  const { kind, color, acc } = parseAvatar(a)
  const [m, d, l] = PALETTE[color]
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 100 100" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} focusable="false">
      <MoodCtx value={mood}><Body kind={kind} m={m} d={d} l={l} /></MoodCtx>
      <Acc acc={acc} m={m} d={d} />
    </svg>
  )
})

/** A stable character for a name (no photo, no initials): the same person always gets the same one. */
export function nameAvatar(name: string): string {
  let h = 0
  for (const ch of name.replace('משפחת ', '').trim()) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return avatarString(KINDS[h % KINDS.length], (h >>> 4) % PALETTE.length, 0)
}
export function NameAvatar({ name, size = 34 }: { name: string; size?: number }) {
  const on = useContext(AvatarsOn)
  if (!on) return null
  return <Avatar a={nameAvatar(name)} size={size} className="nameav" />
}
