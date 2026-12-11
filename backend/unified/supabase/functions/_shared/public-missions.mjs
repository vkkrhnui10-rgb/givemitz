// ws-fixes (review P2-R1-06): the unauthenticated public-get projection never carries a hidden bonus task (R56).
// A hidden task belongs to the participants who OPENED its box; its title and description stay off every public read.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True when the error only says that the R56 table does not exist on this database (nothing can be hidden then). */
export function hiddenTableAbsent(error) {
  const code = error && typeof error === 'object' ? String(error.code ?? '') : '';
  return code === '42P01' || code === 'PGRST205' || code === 'PGRST200';
}

/**
 * @param {unknown[]} missions rows of the active missions of the campaign
 * @param {{mission_id:string}[]|null} hiddenRows rows of gm_r56_hidden_missions for the campaign
 * @param {unknown} hiddenError the read error of hiddenRows, if any
 * @returns {unknown[]} the missions that may be shown publicly; throws when it cannot tell (fail closed)
 */
export function publicMissions(missions, hiddenRows, hiddenError) {
  if (hiddenError && !hiddenTableAbsent(hiddenError)) throw new Error('Hidden task list unavailable');
  const hidden = new Set((Array.isArray(hiddenRows) ? hiddenRows : [])
    .map((h) => (h && typeof h === 'object' ? String(h.mission_id ?? '').toLowerCase() : ''))
    .filter((id) => UUID_RE.test(id)));
  return (Array.isArray(missions) ? missions : []).filter((m) => m && typeof m === 'object' && !hidden.has(String(m.id ?? '').toLowerCase()));
}
