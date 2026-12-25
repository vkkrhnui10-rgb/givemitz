/** "דיווח אחד", "12 דיווחים": on its first day every campaign has one of something. */
export const count = (n: number, one: string, many: string) => (n === 1 ? one : `${n.toLocaleString('he-IL')} ${many}`)
