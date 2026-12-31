/** One way to say who is where, on every screen: equal points share the place (1, 1, 3). */
export const placeOf = (rows: readonly { points: number }[], row: { points: number }): number => 1 + rows.filter((x) => x.points > row.points).length
