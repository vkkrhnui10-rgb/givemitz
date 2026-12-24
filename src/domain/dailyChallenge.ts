import type { Task } from './app'

/**
 * The daily challenge (R54) highlights one active special task (⭐) a day, in turn by creation order
 * (gm_r54_challenge_mission on the server). With a single special task it is the same task every day,
 * which the owner does not see coming: "יום בחיי קמפיין" (round 2) found it with the "מלחמת השבטים" model,
 * whose only special task can be reported once, so from day two the "challenge" is a task nobody can do again.
 */
export function dailyChallengeWarning(tasks: Pick<Task, 'title' | 'special' | 'active' | 'repeat'>[]): string | null {
  const pool = tasks.filter((t) => t.special && t.active)
  if (pool.length === 0) return 'עוד אין משימה מיוחדת (⭐), ולכן אין אתגר להציג. מסמנים משימה כמיוחדת בעריכת המשימה.'
  if (pool.length > 1) return null
  const [t] = pool
  return `יש רק משימה מיוחדת אחת, "${t.title}", ולכן היא תהיה האתגר בכל יום${t.repeat === 'once' ? ', ואפשר לדווח עליה רק פעם אחת' : ''}. כדי שהאתגר יתחלף, מסמנים עוד משימות כמיוחדות (⭐).`
}
