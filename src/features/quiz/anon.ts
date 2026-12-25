import { KIND_LABEL, parseAvatar } from './avatars'
import type { PublicView } from './engine'

/** The colours of PALETTE, in its order: for "שועל ...", and for the one feminine character (צפרדע). */
const COLOR = [['כתום', 'כתומה'], ['כחול', 'כחולה'], ['ירוק', 'ירוקה'], ['סגול', 'סגולה'], ['צהוב', 'צהובה'], ['אדום', 'אדומה'], ['טורקיז', 'טורקיז'], ['אפור', 'אפורה']]
const called = (avatar: string) => { const { kind, color } = parseAvatar(avatar); return `${KIND_LABEL[kind]} ${COLOR[color][kind === 'frog' ? 1 : 0]}` }

/** A screen that may not show names calls each player by the character ("חתול ירוק"), so the name stays the same all game. */
export function byCharacter(v: PublicView): PublicView {
  if (!v.namesHidden) return v
  const name = <T extends { name: string; avatar: string }>(l: T[]): T[] => {
    const used = new Map<string, number>()
    return l.map((p) => { const base = called(p.avatar), n = used.get(base) ?? 0; used.set(base, n + 1); return { ...p, name: n ? `${base} (${n + 1})` : base } })
  }
  return { ...v, lobby: name(v.lobby), board: v.board && name(v.board), ...(v.answered ? { answered: { ...v.answered, recent: name(v.answered.recent) } } : {}), ...(v.reactions ? { reactions: name(v.reactions) } : {}) }
}
