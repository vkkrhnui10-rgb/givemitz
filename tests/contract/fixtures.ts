/**
 * What the database returns for each RPC in the contract tests. Every shape here is copied from the RETURN statement of the
 * latest definition of that function in backend/unified/supabase (migration or candidate), with the SQL key names as is.
 * These are not invented answers: a fixture that differs from the SQL is a bug in this file.
 * Values are chosen so a field read from the wrong key shows up (non-zero numbers, distinct strings).
 */
import { B, C, CITY, G, ORDER, G2, ITEM, M, P, Q, R, S, SLUG, U, X } from './ids'
import { makeDocument } from 'gm/studio/editor-model.mjs'
import { createHash } from 'node:crypto'
import { PROOF_PNG } from './edge-harness'
import { buildRules } from '../../src/domain/rafflePlan'
import * as E from '../../backend/unified/supabase/functions/_shared/live-quiz-engine.gen.mjs'
import { quizInput, runOf } from '../../backend/unified/supabase/functions/_shared/live-quiz.mjs'
import { SAMPLE_QUIZ } from '../../src/features/quiz/samples'

type A = Record<string, any>
export const NOW = '2026-12-20T10:00:00.000Z', LATER = '2026-12-23T10:00:00.000Z'
const lc = (x: unknown) => String(x).toLowerCase()

/** gm_admin_campaign_record (r54): record || entitlement */
export function record(id: string = C, over: A = {}): A {
  const e = { plan_code: 'free', participant_limit: 10, starts_at: NOW, ends_at: LATER, run_id: R, run_status: 'ACTIVE' }
  return {
    daily_challenge_enabled: false, reward_shop_enabled: false,
    capabilities: { daily_challenge: true, flash_tasks: true, quiz: true, reward_shop: true, studio_history_v1: true, raffles: false, wheel: false },
    search_indexable: false, levels: [], personal_goal_enabled: false, paid_credit: null,
    id: lc(id), slug: SLUG, name: 'מלחמת השבטים', status: 'DRAFT', org_kind: 'youth', plan_code: 'free', goal_unit: 'מעשים טובים', goal_amount: 5000,
    strategy: 'competition', competition: 'group', theme_key: 'branch', description: 'יום אחד של מעשים טובים', cover_url: null, logo_url: null, name_privacy: 'initials',
    config_revision: 3, version: 3, revision: 3, created_at: '2026-12-01T10:00:00.000Z', duration_days: 3, duration_hours: 72, start_mode: 'today', requested_start_date: null,
    groups: [{ id: G, name: 'אש', color: 'spark' }, { id: G2, name: 'מים', color: 'sky' }], entitlement: e, ...e, ...over,
  }
}
/** gm_admin_mission_catalog (r54) */
export const mission = (over: A = {}): A => ({
  id: M, title: 'פרק תהילים', activity_key: 'tehillim', impact_unit: 'פרקים', step_size: 1, points_per_step: 5, entries_per_step: 0, verify_mode: 'MANUAL', is_active: true, version: 2,
  proof_mode: 'NONE', field_schema: [{ id: 'quantity', type: 'number', required: true }], description: '', task_kind: 'tehillim', repeat_mode: 'daily', daily_limit: 10,
  scheduled_from: null, is_special: false, available_until: null, quiz: false, created_at: '2026-12-01T10:00:00.000Z', ...over,
})
/** gm_get_campaign_story (s29) */
const story = (a: A) => ({ version: 1, campaign_id: a.p_campaign, revision: 2, rules: 'לדווח רק על מה שעשיתם', announcements: [], prizes: [{ title: 'פיצה לקבוצה', description: 'לקבוצה המנצחת' }], spotlights: [] })

export const FIXTURES: Record<string, unknown | ((a: A) => unknown)> = {
  // ---- campaigns ----
  gm_admin_list_campaigns: () => [record()],
  gm_admin_campaign_record: (a) => record(a.p_campaign),
  gm_admin_mission_catalog: (a) => ({ campaign_id: a.p_campaign, campaign_status: 'DRAFT', editable: true, missions: [mission()] }),
  gm_get_campaign_story: story,
  gm_set_campaign_story: story,
  gm_create_campaign_idempotent: () => ({ campaign_id: C, replayed: false }),
  gm_set_draft_campaign_slug: (a) => ({ campaign_id: a.p_campaign, slug: a.p_slug, unchanged: false }),
  gm_update_campaign_s39: (a) => ({ ...record(a.p_campaign, { version: a.p_expected_version + 1 }), unchanged: false }),
  gm_set_campaign_search: (a) => ({ campaign_id: a.p_campaign, slug: SLUG, search_indexable: a.p_on }),
  gm_set_campaign_personal_goal: (a) => ({ campaign_id: a.p_campaign, personal_goal_enabled: a.p_on, changed: true }),
  gm_set_campaign_levels: (a) => ({ campaign_id: a.p_campaign, levels: a.p_levels ?? [], changed: true }),
  gm_save_mission_s39: (a) => ({ mission_id: a.p_mission, version: (a.p_expected_version ?? 0) + 1, created: (a.p_expected_version ?? 0) === 0, unchanged: false }),
  gm_r107_end_now: () => ({ run_id: R, ends_at: NOW, already_ended: false }),
  gm_extend_free: (a) => ({ run_id: R, ends_at: a.p_new_end }),
  gm_extend_paid: (a) => ({ run_id: R, ends_at: a.p_new_end, entitlement_deadline_at: a.p_new_end }),
  gm_activate_free: () => ({ run_id: R, starts_at: NOW, ends_at: LATER, participant_limit: 10, plan: 'free' }),
  gm_cancel_public_campaign: (a) => ({ status: 'CANCELLED', campaign_id: a.p_campaign }),
  gm_r49_double_hour: (a) => ({ campaign_id: a.p_campaign, multiplier: 2, window: a.p_action === 'start' ? { starts_at: NOW, ends_at: '2026-12-20T11:00:00.000Z' } : null, active: a.p_action === 'start', changed: a.p_action !== 'read', used: a.p_action === 'start' ? 1 : 0, max: 3 }),
  // ---- modules (r27 get/set) ----
  gm_get_campaign_modules: (a) => ({ version: 1, campaign_id: a.p_campaign, status: 'DRAFT', effective: { leaderboard: true, group_leaderboard: true, daily_challenge: false, campaign_rules: true }, module_status: {} }),
  gm_set_campaign_modules: (a) => ({ version: 1, campaign_id: a.p_campaign, status: 'DRAFT', effective: { leaderboard: true, group_leaderboard: true, campaign_rules: true, ...(a.p_patch ?? {}) }, module_status: {} }),
  // ---- reports and participants (s41) ----
  gm_submit_batch: (a) => a.p_reports.map((r: A) => ({ client_request_id: r.client_request_id, status: 'accepted', submission_id: S })),
  gm_participant_report_history: () => ({ reports: [{ submission_id: S, client_request_id: U(40), mission_id: M, mission_title: 'פרק תהילים', quantity: 1, status: 'APPROVED', points: 5, reason: null, created_at: NOW, decided_at: NOW }], next_cursor: null }),
  gm_admin_submission_queue: (a) => ({ campaign_id: a.p_campaign, submissions: [{ id: S, mission_title: 'פרק תהילים', participant_alias: 'דני', group_id: G, quantity: 1, status: 'PENDING', points: 5, reason: null, created_at: NOW }], has_more: false, next_cursor: null }),
  gm_s42_queue: () => [{ id: S, mission_title: 'פרק תהילים', participant_alias: 'דני', group_id: G, quantity: 2, status: 'PENDING', created_at: NOW, has_proof: false }],
  gm_approve_batch: (a) => a.p_submission_ids.map((id: string) => ({ submission_id: lc(id), result: 'APPROVED' })),
  gm_reject_submissions_batch: (a) => a.p_submission_ids.map((id: string) => ({ submission_id: lc(id), result: 'REJECTED' })),
  gm_admin_list_participants: () => ({ participants: [{ profile_id: P, alias: 'דני', group_id: G, approved_points: 40, approved_reports: 8, pending_reports: 1, last_report_at: NOW, created_at: NOW }], next_cursor: null }),
  gm_admin_assign_group: (a) => ({ profile_id: a.p_profile, group_id: a.p_group, unchanged: false }),
  gm_adjust_score: () => ({ correction_id: U(41), already_applied: false, current_points: 50 }),
  gm_participant_progress: () => ({ score: 40, entries: 2, impact: 8, approved: 8, pending: 1, goal_enabled: true, goal: 50 }),
  gm_set_personal_goal: (a) => ({ goal: a.p_target, changed: true }),
  gm_recover_profile: (a) => ({ profile_id: a.p_profile, run_id: R, alias: 'דני' }),
  gm_enroll_idempotent: () => ({ profile_id: U(42), replayed: false }),
  // ---- direct table reads (public-get, slug-available) ----
  'from:campaigns': (a) => (String(a.ops.find((o: any[]) => o[0] === 'select')?.[1]) === 'id' ? [] : [{ id: C, slug: SLUG, name: 'מלחמת השבטים', org_kind: 'youth', status: 'FREE_ACTIVE', goal_unit: 'מעשים טובים', goal_amount: 5000, strategy: 'competition', theme_key: 'branch', description: 'יום אחד', name_privacy: 'initials' }]),
  'from:missions': () => [{ id: M, title: 'פרק תהילים', impact_unit: 'פרקים', field_schema: [{ id: 'quantity', type: 'number', required: true }], verify_mode: 'MANUAL', description: '', repeat_mode: 'daily', daily_limit: 10, scheduled_from: null, is_special: false, proof_mode: 'NONE' }],
  'from:campaign_groups': () => [{ id: G, name: 'אש' }, { id: G2, name: 'מים' }],
  'from:campaign_runs': () => [{ id: R, mode: 'FREE', starts_at: NOW, ends_at: LATER, participant_limit: 10 }],
  'from:gm_r56_hidden_missions': () => [],
  // ---- team (s43/s45/r81) ----
  gm_s42_team: (a) => ({
    list: { staff: [{ campaign_id: C, user_id: U(30), role: 'guide', group_id: G, permissions: ['read', 'review'], active: true, created_at: NOW }], invites: [{ id: U(31), campaign_id: C, email: 'guide@example.com', role: 'guide', group_id: G, permissions: ['read'], expires_at: LATER }] },
    invite: { id: U(31), ok: true }, revoke: { id: U(30), ok: true }, 'cancel-invite': { id: U(31), ok: true },
    accept: { campaign_id: C, role: 'guide' },
    'my-campaigns': [{ id: C, name: 'מלחמת השבטים', slug: SLUG, role: 'guide', permissions: ['read', 'review'], group_id: G }],
  } as A)[a.p_action] ?? { ok: true },
  gm_s45_team_dashboard: (a) => ({ id: a.p_campaign, name: 'מלחמת השבטים', slug: SLUG, role: 'guide', group_id: G, status: 'FREE_ACTIVE', run_id: R, starts_at: NOW, ends_at: LATER, permissions: ['read', 'review'], participants: 12, pending: 3, points: 340, impact: { 'פרקים': 25 } }),
  // ---- control (operator) ----
  gm_s44_control: () => ({ campaigns: 7, active: 3, organizations: 5, verified_amount_agorot: 39800, pending_reports: 4, settings: {}, ai_requests_today: 2, ai_daily_limit: 100 }),
  gm_s42_control: () => [{ id: C, name: 'מלחמת השבטים', status: 'LIVE', plan_code: 'regular', created_at: NOW }],
  gm_s46_control: (a) => ({
    prices: [{ code: 'regular', amount_agorot: 19900, version: 2, updated_at: NOW }],
    discounts: [{ campaign_id: C, code: 'regular', basis_points: 2000, expires_at: LATER, version: 1 }],
    'discount-save': { campaign_id: C, code: 'regular', basis_points: 2000, expires_at: LATER, version: 1 },
    grant: { run_id: R, deadline_at: LATER, plan_code: 'regular', replayed: false, participant_limit: 150 },
    'account-suspend': { user_id: U(32), suspended: true },
    'accounts-page': { items: [{ id: U(20), owner_id: U(1), display_name: 'סניף מרכז', created_at: NOW, suspended: false }], next_offset: null },
    health: { snapshot_due: 1, snapshot_failures: 2, payment_pending: 3, verified_unapplied: 4, suspended_accounts: 5, complimentary_grants: 6 },
  } as A)[a.p_action],
  gm_s45_control_campaign: (a) => ({ id: a.p_campaign, name: 'מלחמת השבטים', slug: SLUG, status: 'LIVE', plan_code: 'regular', org_kind: 'youth', run_id: R, ends_at: LATER, deadline_at: LATER, capacity: 150, pending: 4, staff: 2, paid_agorot: 19900 }),
  gm_s45_control_extend: (a) => ({ campaign_id: a.p_campaign, ends_at: a.p_end }),
  // ---- results (r21/r37) ----
  gm_r21_results: (a) => {
    const snap = { schema: 1, campaign_id: a.p_campaign, run_id: R, ends_at: LATER, competition: 'group', config_revision: 3, points: '340', pending: 0, approved: 30, rejected: 1, participants: 12, score_entries: 31, impact: { 'פרקים': '25' }, groups: [{ id: G, name: 'אש', color: 'spark', points: 200, participants: 6, impact_by_unit: [{ unit: 'פרקים', amount: 15 }] }, { id: G2, name: 'מים', color: 'sky', points: 140, participants: 6, impact_by_unit: [] }], raffle_ready: true, group_score_leaders: [G] }
    const digest = 'e'.repeat(64)
    if (a.p_action === 'approve') return { snapshot: snap, digest, version: a.p_version + 1, eligible: true, certificate: { version: a.p_version + 1, digest, approved_at: NOW, payload: snap }, current_matches_certificate: true, replayed: false, approved_request_version: a.p_version + 1, public_final: false }
    return { snapshot: snap, digest, version: 0, eligible: true, certificate: null, current_matches_certificate: false, replayed: false, approved_request_version: null, public_final: false }
  },
  // ---- studio (s43/s44/s47/s48/r53) ----
  gm_s43_studio: (a) => ({ campaign_id: a.p_campaign, name: 'מלחמת השבטים', slug: SLUG, org_kind: 'youth', status: 'FREE_ACTIVE', competition: 'group', starts_at: NOW, ends_at: LATER, group_scoped: false, goal: 5000, goal_unit: 'מעשים טובים', participants: 12, impact: { 'מעשים טובים': 120 }, today_impact: { 'מעשים טובים': 20 }, provider: null }),
  gm_s44_assets: () => [{ id: U(50), kind: 'font', name: 'היבו', spec: { path: '/studio-fonts/heebo.woff2', sha256: 'f'.repeat(64), license: 'OFL', redistribution_approved: true, family: 'Heebo' }, version: 1 }],
  gm_s47_document: (a) => ({
    list: [{ id: X, name: 'מודעה', version: 2, updated_at: NOW }],
    get: { id: a.p_id, name: 'מודעה', version: 2, updated_at: NOW, document: DOC },
    save: { id: a.p_id, name: a.p_name?.trim(), version: (a.p_version ?? 0) + 1 },
    delete: { id: a.p_id, deleted: true },
  } as A)[a.p_action],
  gm_s48_brand: (a) => (a.p_action === 'get' ? { brand: null, version: 0, can_edit: true } : { brand: a.p_brand, version: a.p_version + 1, can_edit: true }),
  gm_r28_studio_history_read: (a) => (a.p_version == null ? { id: a.p_id, current_version: 3, revisions: [{ version: 2, name: 'מודעה', saved_at: NOW }, { version: 1, name: 'מודעה', saved_at: NOW }] } : { id: a.p_id, current_version: 3, version: a.p_version, name: 'מודעה', document: DOC }),
  // ---- billing (s46) ----
  gm_s46_owner_prices: () => [{ code: 'extended', list_price_agorot: 34900, discount_basis_points: 0, amount_agorot: 34900, price_version: 1 }, { code: 'regular', list_price_agorot: 19900, discount_basis_points: 2000, amount_agorot: 15920, price_version: 2 }],
  gm_prepare_grow_order: (a) => ({ order_id: U(60), amount_agorot: 15920, plan_code: a.p_plan, state: 'PENDING', link_id: null, checkout_url: null }),
  gm_bind_grow_link: (a) => ({ order_id: a.p_order, checkout_url: a.p_url, amount_agorot: 15920, state: 'PENDING' }),
  gm_grow_order_status: (a) => ({ order_id: a.p_order, state: 'VERIFIED', amount_agorot: 15920, plan_code: 'regular', activated: false, activate_by: LATER, checkout_url: null }),
  // ---- game modules (r54) ----
  gm_r54_set_daily_challenge: (a) => ({ campaign_id: a.p_campaign, daily_challenge_enabled: a.p_on, changed: true }),
  gm_r54_flash_window: (a) => ({ mission_id: a.p_mission, version: a.p_version + 1, scheduled_from: a.p_starts, available_until: a.p_ends, changed: true }),
  gm_r54_quiz: (a) => (a.p_action === 'clear' ? { mission_id: a.p_mission, configured: false, options: null, correct: null, version: a.p_version + 1, locked: false, changed: true }
    : { mission_id: a.p_mission, configured: true, options: a.p_options ?? ['36', '44'], correct: a.p_correct ?? '36', version: a.p_action === 'read' ? 2 : a.p_version + 1, locked: false, changed: a.p_action !== 'read' }),
  gm_r54_quiz_answer: (a) => ({ submission_id: S, correct: a.p_answer === '36', status: a.p_answer === '36' ? 'APPROVED' : 'REJECTED', points: a.p_answer === '36' ? 5 : 0, replayed: false }),
  // ---- reward shop (r30/r31/r65) ----
  gm_r30_participant: (a) => (a.p_action === 'buy'
    ? { campaign_id: a.p_campaign, run_id: a.p_run, profile_id: a.p_profile, item_id: a.p_item, request_id: a.p_request, order_id: U(61), points: 30, state: 'RESERVED', replayed: false, wallet: { earned: 40, spent: 30, available: 10, deficit: 0 } }
    : { campaign_id: a.p_campaign, run_id: a.p_run, profile_id: a.p_profile, enabled: true, can_buy: true, wallet: { earned: 40, spent: 0, available: 40, deficit: 0 }, items: [SHOP_ITEM], orders: [] }),
  gm_r30_owner: (a) => ({
    catalog: { campaign_id: a.p_campaign, enabled: true, version: 4, categories: true, items: [SHOP_ITEM] },
    toggle: { campaign_id: a.p_campaign, enabled: a.p_args.enabled, version: a.p_args.version + 1, categories: true, items: [SHOP_ITEM] },
    'save-item': { campaign_id: a.p_campaign, items: [{ ...SHOP_ITEM, ...a.p_args, version: a.p_args.version + 1 }] },
    orders: { campaign_id: a.p_campaign, orders: [{ id: U(61), run_id: R, profile_id: P, alias: 'דני', item_id: ITEM, item_name: 'כרטיס לסרט', points: 30, state: 'RESERVED', created_at: NOW }], next_cursor: null },
    resolve: { campaign_id: a.p_campaign, order_id: a.p_args.order_id, state: a.p_args.state },
  } as A)[a.p_action],
  // ---- surprise boxes (r56/r70/r71) ----
  gm_r56_box_list: (a) => ({ campaign_id: a.p_campaign, role: 'owner', group_id: null, can_manage: true, editable: true, boxes: [BOX()], hidden_missions: [], levels: [0, 50, 150] }),
  gm_r56_box_save: (a) => ({ box: BOX({ id: a.p_box ?? B, version: (a.p_version ?? 0) + 1, ...a.p_input, weights: a.p_input.weights ?? null }), changed: true }),
  gm_r56_box_codes_add: (a) => ({ box_id: a.p_box, added: a.p_codes.length, total: 10, left: 8 }),
  gm_r56_box_grant: () => ({ grant_id: X, replayed: false, points: 10, state: 'SEALED' }),
  gm_r56_box_grants: () => ({ grants: [{ grant_id: X, box_id: B, title: 'הפתעה', design: 'gift', profile_id: P, alias: 'דני', group_id: G, source: 'manual', state: 'OPENED', granted_at: NOW, opened_at: NOW, points: 10, prize_name: 'פיצה', prize_state: 'PENDING' }], next: null }),
  gm_r56_box_redeem: (a) => ({ grant_id: a.p_grant, prize_state: a.p_state, changed: true }),
  gm_r56_box_history: () => ({ events: [{ id: U(62), action: 'box.granted', subject_id: X, actor: 'owner', metadata: { box_id: B, profile_id: P, source: 'manual', points: 10 }, at: NOW }] }),
  gm_r56_mission_hidden: (a) => ({ mission_id: a.p_mission, hidden: a.p_hidden, changed: true }),
  gm_r56_my_boxes: (a) => ({ campaign_id: a.p_campaign, run_id: a.p_run, profile_id: a.p_profile, own_points: 40,
    boxes: [{ grant_id: X, design: 'gift', title: 'הפתעה', teaser: 'מה יש בפנים?', state: 'SEALED', granted_at: NOW }, { grant_id: U(63), design: 'gold', title: 'זהב', teaser: '', state: 'OPENED', granted_at: NOW, opened_at: NOW, content: [{ kind: 'points', amount: 10 }, { kind: 'greeting', text: 'כל הכבוד' }], prize_state: null }],
    next: [{ design: 'treasure', title: 'אוצר', teaser: 'עוד קצת', kind: 'points', at: 100, level: null }], missions: [], streak: { current: 3, best: 5 } }),
  gm_r56_open_box: (a) => ({ grant_id: a.p_grant, design: 'gift', title: 'הפתעה', state: 'OPENED', opened_at: NOW, content: [{ kind: 'points', amount: 10 }, { kind: 'code', label: 'קוד הנחה', code: 'CODE-1111' }], prize_state: null, replayed: false }),
  gm_r71_catch_get: () => ({ configured: true, enabled: true, kind: 'button', start_hour: 10, end_hour: 20, box_id: B, today_winner: null }),
  gm_r71_catch_save: (a) => ({ configured: true, ...a.p_input, today_winner: null }),
  gm_r71_catch_state: () => ({ phase: 'live', kind: 'button', start_hour: 10, end_hour: 20 }),
  gm_r71_catch_claim: () => ({ phase: 'taken', won: true }),
  // ---- GiveMitz Live quizzes (r72/r76): rows as the SQL returns them; the stored public view is the engine's, as at commit time ----
  gm_r72_quiz_list: () => ({ quizzes: [QUIZ_ROW()], runs: [{ run_id: X, quiz_id: Q, title: QUIZ_ROW().title, code: '123456', state: 'LOBBY', practice: false, created_at: NOW, players: 2 }] }),
  gm_r72_quiz_save: (a) => QUIZ_ROW({ ...a.p_quiz, id: a.p_quiz.id ?? U(64), version: (a.p_quiz.version ?? 0) + 1 }),
  gm_r72_quiz_get: (a) => QUIZ_ROW({ id: a.p_quiz }),
  gm_r103_phone_setting: () => ({ enabled: true, callers: 4 }),
  gm_r102_account: () => ({ pending: false, cancellable: false, due_at: null, blocker: null, campaigns: 1, participants: 3 }),
  gm_r72_quiz_archive: () => ({ ok: true }),
  gm_r72_run_start: () => ({ run_id: X, code: '123456' }),
  gm_r72_host_load: () => ({ run: RUN_ROW(), now: Date.parse(NOW), players: QUIZ_PLAYERS, standings: [], answered_now: 0 }),
  gm_r72_commit: (a) => a.p_expected + 1,
  gm_r72_standings: () => [],
  gm_r72_distribution: () => ({ counts: {}, answered: 0, correct: 0, wrong: 0, eligible: 2, noAnswer: 2 }),
  gm_r72_report: () => ({ run: { ...RUN_ROW(), state: 'COMPLETED' }, standings: [{ playerId: P, name: 'דני', avatar: 'lion.1.2', teamId: null, score: 900, correct: 3, answered: 4, timeMs: 12000 }], dist: RUN_ROW().questions.map(() => ({ counts: { o1: 1, o2: 1 }, answered: 2, correct: 1, wrong: 1, eligible: 2, noAnswer: 0 })), awards: {} }),
  gm_r72_public: () => ({ run_id: X, campaign_id: C, slug: SLUG, title: QUIZ_ROW().title, state: 'LOBBY', public: PUBLIC_VIEW(), now: Date.parse(NOW), players: 2, lobby: QUIZ_PLAYERS.map((p) => ({ name: p.name, avatar: p.avatar })) }),
  gm_r72_teasers: () => [{ quiz_id: Q, title: QUIZ_ROW().title, cover_emoji: '🕎', scheduled_at: null, live: { code: '123456', state: 'LOBBY', players: 2 } }],
  gm_r72_join: () => STATE_OF(),
  gm_r72_state: () => STATE_OF(),
  gm_r72_answer: () => ({ accepted: true, repeated: false }),
  gm_r72_media_set: () => ({ ok: true }),
  // ---- generator (r57) ----
  gm_r57_capabilities: () => ({ plan: true, templates: true, duplicate: true, template_limit: 50 }),
  gm_r57_plan: (a) => (a.p_action === 'read' ? { campaign_id: a.p_campaign, version: 2, plan: { schema: 1, source: 'rules', occasion: 'חנוכה' }, updated_at: NOW } : { campaign_id: a.p_campaign, version: a.p_version + 1, changed: true, double_hours: 'applied' }),
  gm_r57_template_list: () => ({ templates: [{ id: X, name: 'תבנית חנוכה', description: 'שמונה ימים', source_kind: 'generator', version: 1, updated_at: NOW }] }),
  gm_r57_template_get: (a) => ({ id: a.p_id, name: 'תבנית חנוכה', description: 'שמונה ימים', source_kind: 'generator', version: 1, updated_at: NOW, blueprint: { schema: 1 } }),
  gm_r57_template_save: (a) => ({ id: a.p_id, version: a.p_version + 1, changed: true, replayed: false }),
  gm_r57_template_delete: (a) => ({ id: a.p_id, deleted: true }),
  gm_r57_template_from_campaign: (a) => ({ id: a.p_id, version: 1, changed: true, replayed: false }),
  gm_r57_duplicate_preview: (a) => ({ campaign_id: a.p_source, name: 'מלחמת השבטים', status: 'ENDED', source_start: NOW, timezone: 'Asia/Jerusalem', components: {
    tasks: { count: 3 }, groups: { count: 2 }, points: { present: true }, rules: { present: true }, levels: { count: 0 }, goals: { present: true }, gamification: { present: false, double_hours: 0 },
    prizes: { count: 1 }, shop: { count: 0 }, design: { present: true, brand: false }, flyers: { count: 0 }, messages: { present: false }, boxes: { present: false, count: 0, plan: false }, automations: { count: 0 }, mission_rules: { count: 0 } } }),
  gm_r57_duplicate_campaign: () => ({ campaign_id: U(66), replayed: false, copied: { tasks: 3 }, skipped: [] }),
  gm_r57_ai_draft_take: () => ({ allowed: false, used: 20, limit: 20, resets_at: LATER }),
  // ---- schools (r63) ----
  gm_r63_admin: (a) => ({
    state: { capability: 'schools_v1', scope: { role: 'owner', group_id: null, can_mark: true, can_bonus: true, manage: true }, strategy: 'both', timezone: 'Asia/Jerusalem', settings: { bonus_student_daily: 10, bonus_teacher_daily: 50, undo_minutes: 15 }, participant_limit: 150, enrolled: 40,
      task_modes: [{ mission_id: M, mode: 'teacher', window_start: null, window_end: null }], teachers: [{ user_id: U(33), group_id: G, can_mark: true, can_bonus: false, active: true }], classes: [{ id: G, name: 'ג1', students: 25, imported: 25, claimed: 12, class_code: true }] },
    import: a.p_args.dry_run === true ? { dry_run: true, rows: 1, new: 1, existing: 0, classes_new: 0, room: 110, run_active: true } : { rows: 1, new: 1, updated: 0, unchanged: 0, classes_new: 0, enrolled: 1, run_active: true, replayed: false },
    cards: { issued: (a.p_args.items ?? []).length },
    'remove-student': { removed: true, profile_id: a.p_args.profile_id, proofs_queued_for_deletion: 0 },
    'class-code': { ok: true, active: a.p_args.code_hash !== null },
  } as A)[a.p_action] ?? { ok: true },
  gm_r63_stats: (a) => ({ day: '2026-12-20', days: a.p_days, classes: [{ id: G, name: 'ג1', students: 25, claimed: 12, series: [{ day: '2026-12-20', present: 20, marks: 31, self_reports: 4 }] }] }),
  gm_r63_teacher: (a) => ({
    roster: { day: '2026-12-20', run_id: R, scope: { role: 'teacher', group_id: G, can_mark: true, can_bonus: true, manage: false }, settings: { bonus_student_daily: 10, bonus_teacher_daily: 50, undo_minutes: 15 }, group_id: G, classes: [{ id: G, name: 'ג1' }],
      tasks: [{ id: M, title: 'נוכחות', mode: 'teacher', points: 5, window_start: null, window_end: null, open: true }], students: [{ id: P, alias: 'נועה', group_id: G, claimed: true, card_issued: true, bonus_today: 0, marks: [] }], my_bonus_today: 5 },
    mark: { day: '2026-12-20', results: (a.p_args.items ?? []).map((x: A) => ({ mission_id: x.mission_id, profile_id: x.profile_id, state: 'MARKED' })) },
    unmark: { state: 'UNDONE' },
    bonus: { bonus_id: U(67), replayed: false, points: a.p_args.points, student_today: a.p_args.points, teacher_today: a.p_args.points },
  } as A)[a.p_action],
  gm_r63_class_roster: () => ({ group_id: G, group_name: 'ג1', students: [{ id: P, alias: 'נועה' }] }),
  gm_r63_class_claim: (a) => ({ profile_id: a.p_profile, run_id: R, alias: 'נועה', group_id: G, replayed: false }),
  // ---- city (R67): gm_r67_city_admin / gm_r67_unit by p_op ----
  gm_r67_city_admin: (a) => ({
    capability: { capability: 'city_v1', max_units: 200 },
    list: { cities: [CITY_ROW()] },
    create: { city: CITY_ROW({ name: a.p_args.name, city_name: a.p_args.city_name, mode: a.p_args.mode }) },
    update: { city: CITY_ROW({ version: a.p_args.version + 1 }) },
    publish: { city: CITY_ROW({ status: 'LIVE', phase: 'RUNNING' }), replayed: false },
    end: { city: CITY_ROW({ status: 'ENDED', phase: 'ENDED' }), replayed: false },
    get: { city: CITY_ROW(), board: CITY_BOARD(), members: [{ key: X, name: 'סניף מרכז', kind: 'school', status: 'requested', population: 120, consented_at: NOW, activated_at: null, ended_at: null, invite: 'בית ספר' }],
      invites: [{ id: U(80), label: 'בית ספר', kind: 'school', max_uses: 5, uses: 1, expires_at: LATER, revoked: false, open: true }], messages: [{ id: U(81), text: 'כל הכבוד לכולם', created_at: NOW }], published_at: null, generated_at: NOW },
    invite: { invite: { id: U(80), label: a.p_args.label, kind: a.p_args.kind, max_uses: a.p_args.max_uses, uses: 0, expires_at: LATER } },
    'message-add': { id: U(81) },
    export: { city: CITY_ROW(), board: CITY_BOARD(), generated_at: NOW },
  } as A)[a.p_op] ?? { ok: true, replayed: false },
  gm_r67_unit: (a) => ({
    preview: { city: { name: 'עיר של חסד', city_name: 'ירושלים', mode: 'schools', metric: 'points', impact_unit: null, normalization: 'none', min_participants: 10, starts_at: NOW, ends_at: LATER, description: 'כל העיר יחד' },
      invite: { kind: 'school', needs_approval: true, expires_at: LATER }, consent_version: 'city-consent-v1', campaigns: [{ id: C, name: 'מלחמת השבטים', status: 'ACTIVE', in_city: false }] },
    join: { status: 'requested', replayed: false },
    status: { membership: { status: 'active', kind: 'school', display_name: 'סניף מרכז', population: 120, consented_at: NOW, city: { name: 'עיר של חסד', city_name: 'ירושלים', mode: 'schools', slug: 'city-abcde12345', phase: 'RUNNING', metric: 'points', normalization: 'none' } } },
    leave: { ok: true, replayed: false },
  } as A)[a.p_op],
  // ---- extras: tehillim (R73), wheel (R74), tickets (R78), staff tickets (R80) ----
  gm_r73_public: () => TEH(),
  gm_r73_state: () => ({ ...TEH(), mine: 23, my_pending: 0, free_chapters: [24, 25, 26] }),
  gm_r73_claim: () => ({ state: 'claimed', chapter: 23, round: 1 }),
  gm_r73_release: () => TEH(),
  gm_r73_done: () => ({ ...TEH({ read: 41 }), counted: true, book_completed: false }),
  gm_r73_book: (a) => ({ ...TEH(), request_id: U(85), pending: a.p_chapters.length }),
  gm_r73_get: () => ({ configured: true, ...TEH(), pending: [{ id: X, name: 'דני', chapters: [1, 2, 3], at: NOW }] }),
  gm_r73_save: (a) => ({ configured: true, ...TEH({ enabled: a.p_input.enabled, mode: a.p_input.mode }), pending: [] }),
  gm_r73_decide: () => ({ configured: true, ...TEH(), pending: [] }),
  gm_r74_state: () => ({ enabled: true, slices: WHEEL, mine: null, recent: [{ name: 'רותי', label: '10' }] }),
  gm_r74_spin: () => ({ slice: 1, label: '10', points: 10, again: false }),
  gm_r74_get: () => ({ enabled: true, slices: WHEEL, spun_today: 7 }),
  gm_r74_save: (a) => ({ enabled: a.p_input.enabled, slices: a.p_input.slices, spun_today: 7 }),
  gm_r78_my_tickets: () => ({ daily: 3, tasks: 12, manager: 2, total: 17, counts_in_final: true, final_tickets: 17, final_pool: 340, chance_pct: 5, grants: [{ tickets: 2, reason: 'השתתפות בפעילות', at: NOW }] }),
  gm_r78_ticket_table: () => ({ people: 1, tickets: 17, counts_in_final: true, rows: [{ profile_id: P, name: 'דני', daily: 3, tasks: 12, manager: 2, total: 17 }] }),
  gm_r78_grant: (a) => ({ tickets: a.p_tickets, manual_total: a.p_tickets + 2, already_granted: false }),
  gm_r80_staff_tickets_state: () => ({ enabled: true }),
  gm_r80_set_staff_tickets: (a) => ({ enabled: a.p_enabled }),
  gm_r80_staff_ticket_view: () => ({ enabled: true, group_id: G, given_today: 2, left_today: 28, per_student_day: 5, per_grant: 5, rows: [{ profile_id: P, name: 'דני', manual: 2, mine_today: 1 }] }),
  gm_r80_staff_grant: (a) => ({ grant_id: U(86), tickets: a.p_tickets, manual_total: 3, given_today: 3, left_today: 27, already_granted: false }),
  // ---- raffles (R27/R29/R36/R79) ----
  gm_r79_raffle_review: (a) => ({ campaign_id: a.p_campaign, status: 'LIVE', timezone: 'Asia/Jerusalem', has_run: true, private_progress: false, rules_text: RAFFLE_RULES, rules_sha256: sha(RAFFLE_RULES),
    approval: { prize_name: RAFFLE_PLAN.final[0], terms_sha256: sha(RAFFLE_RULES), approved_at: NOW }, daily: RAFFLE_PLAN.daily, final: RAFFLE_PLAN.final }),
  gm_r29_daily_status: (a) => ({ campaign_id: a.p_campaign, run_id: a.p_run, schedule: RAFFLE_PLAN.daily, results: [{ day: RAFFLE_DAY, request_id: U(87), awards: [AWARD('כרטיס לסרט', 40)] }] }),
  gm_r29_daily_draw: (a) => ({ campaign_id: a.p_campaign, run_id: a.p_run, day: a.p_day, request_id: a.p_request, awards: [AWARD('כרטיס לסרט', 40)], already_drawn: false }),
  gm_r36_final_status: (a) => ({ campaign_id: a.p_campaign, run_id: a.p_run, prizes: RAFFLE_PLAN.final, terms_sha256: sha(RAFFLE_RULES), closed: false, result: null }),
  gm_r36_final_draw: (a) => ({ campaign_id: a.p_campaign, run_id: a.p_run, request_id: a.p_request, prizes: RAFFLE_PLAN.final, terms_sha256: sha(RAFFLE_RULES), awards: [AWARD('אופניים', 340), AWARD('כרטיס לסרט', 300)], already_drawn: false }),
  gm_r36_approve_final: (a) => ({ campaign_id: a.p_campaign, approved: true, prizes: a.p_prizes, terms_sha256: sha(a.p_terms) }),
  gm_r29_approve_daily: (a) => ({ campaign_id: a.p_campaign, approved: true, schedule: a.p_schedule }),
  // ---- operator view (R82/R84): jsonb_build_object in r82_operator_view / r84_kind_defaults, key for key ----
  gm_r82_operator_view: (a) => ({
    campaign: { id: a.p_campaign, name: 'מלחמת השבטים', slug: SLUG, status: 'LIVE', plan: 'regular', kind: 'youth', timezone: 'Asia/Jerusalem', created_at: NOW, competition: 'groups', name_privacy: 'first_name', public_listing: false, goal_unit: 'מעשים טובים', goal_amount: 1000 },
    organization: { id: U(20), name: 'סניף מרכז', created_at: NOW, suspended: false },
    run: { mode: 'LIVE', status: 'ACTIVE', starts_at: NOW, ends_at: LATER, limit: null },
    counts: { participants: 30, pending: 4, approved: 52, rejected: 1, points: 410, staff: { guide: 2, manager: 1 } },
    tasks: [{ title: 'לעזור בבית', points: 10, tickets: 1, active: true, repeat: 'daily', verify: 'manual', proof: 'none', special: false }],
    groups: [{ name: 'שבט אריה', participants: 15, points: 210 }],
    modules: { quiz: true, reward_shop: false },
    raffle: { rules_saved: true, approved: false, daily_plan: false, final_plan: false },
    week: [{ day: '2026-12-19', reports: 9 }, { day: '2026-12-20', reports: 12 }],
  }),
  gm_r82_raffle_waiting: () => ({ total: 1, rows: [{ campaign_id: C, name: 'מלחמת השבטים', organization: 'סניף מרכז', saved_at: NOW }] }),
  gm_r84_kind_defaults_get: () => ({ rows: [{ kind: 'school', addons: ['quiz', 'tehillim'], updated_at: NOW }, { kind: 'youth', addons: [], updated_at: null }] }),
  gm_r84_kind_defaults_set: (a) => ({ kind: a.p_kind, addons: a.p_addons, changed: true }),
  gm_r84_kind_defaults_for: () => ({ kind: 'school', addons: ['quiz'] }),
  // ---- ops (R58): keys exactly as r58_automations_analytics_candidate.sql builds them ----
  gm_r58_analytics: (a) => ({ version: 1, campaign_id: a.p_campaign, available: true, run_id: R, campaign_status: 'LIVE', run_status: 'ACTIVE', starts_at: NOW, ends_at: LATER, timezone: 'Asia/Jerusalem', scope: { role: 'owner', group_id: null },
    totals: OPS_TOTALS, goal: { unit: 'מעשים טובים', amount: 1000, progress: 412, scope: 'campaign' }, impact_by_unit: [{ unit: 'מעשים טובים', amount: 412 }],
    by_day: [{ date: '2026-12-20', reports: 12, approved: 9, rejected: 1, pending: 2, active: 8, new: 3, returning: 5 }],
    by_hour: Array.from({ length: 24 }, (_, h) => ({ hour: h, reports: h === 17 ? 6 : 0, approved: h === 17 ? 5 : 0 })), by_weekday: Array.from({ length: 7 }, (_, d) => ({ dow: d, reports: d === 0 ? 4 : 0 })),
    tasks: [{ id: M, title: 'לעזור בבית', kind: 'regular', active: true, reports: 20, approved: 17, rejected: 1, participants: 11 }],
    groups: [{ id: G, name: 'שבט אריה', color: '#e11d48', participants: 15, active: 9, reports: 30, approved: 26, points: 210 }],
    ranking_trend: { days: ['2026-12-20'], series: [{ group_id: G, name: 'שבט אריה', color: '#e11d48', points: [210] }] },
    shop: { enabled: true, orders: 4, reserved: 1, fulfilled: 2, cancelled: 1, points_spent: 90, buyers: 3, top_items: [{ name: 'כרטיס לסרט', orders: 2 }] },
    extensions: { boxes: null }, window: { from: '2026-12-14', to: '2026-12-20' }, generated_at: NOW }),
  gm_r58_participants: (a) => ({ rows: [{ profile_id: P, alias: 'דני', group_id: G, points: 120, reports: 14, approved: 12, rejected: 1, pending: 1, last_at: NOW, first_at: NOW, joined_at: NOW, rank: 3 }], total: 31, offset: a.p_args.offset, limit: a.p_args.limit, next_offset: 20, scope: { role: 'owner', group_id: null } }),
  gm_r58_automations: (a) => ({ version: 1, campaign_id: a.p_campaign, role: 'owner', timezone: 'Asia/Jerusalem', rules: [RULE()],
    upcoming: [{ rule_id: X, key: 'start', kind: 'fire', due_at: LATER, attempts: 0 }],
    runs: [{ id: U(95), rule_id: X, rule_name: 'פתיחה', key: 'start', trigger: 'campaign_start', action: 'show_banner', status: 'done', code: null, detail: null, via: 'manual', at: NOW }],
    drafts: [{ id: U(96), kind: 'whatsapp', title: 'הודעה לקבוצה', body: 'יאללה מתחילים', data: {}, at: NOW }],
    double_hour: { used: 1, max: 5 }, capabilities: { grant_box: true, owner_actions: true, levels: 3, goal: true, groups: true, external_send: false },
    scheduler: { last_tick_at: NOW }, limits: { rules: 30, bonus_max: 500, banner_hours_max: 72 } }),
  gm_r58_rule_save: (a) => RULE({ name: a.p_rule.name ?? 'פתיחה', version: (a.p_rule.version ?? 0) + 1 }),
  gm_r58_fire_manual: (a) => ({ rule_id: a.p_rule, status: 'done', code: null, replayed: false }),
  gm_r58_run_due: () => ({ processed: 2, done: 1, box_goals: 0 }),
  gm_r58_draft_dismiss: (a) => ({ id: a.p_draft, dismissed: true }),
  gm_r58_org_overview: () => ({ version: 1, organization: { id: U(20), name: 'סניף מרכז' },
    campaigns: [{ id: C, name: 'מלחמת השבטים', slug: SLUG, status: 'LIVE', starts_at: NOW, ends_at: LATER, goal: { unit: 'מעשים טובים', amount: 1000, progress: 412 }, totals: OPS_TOTALS }],
    goals: [{ id: X, name: 'יעד', unit: 'מעשים', amount: 1000, version: 2, parts: [{ campaign_id: C, name: 'מלחמת השבטים', amount: 412 }] }], generated_at: NOW }),
  gm_r58_org_goal: (a) => (a.p_op === 'remove' ? { removed: a.p_goal.id } : { id: X, version: 1 }),
  gm_r58_transfer: (a) => ({
    status: { campaign_id: a.p_args.campaign_id, pending: { email: 'new@example.com', expires_at: LATER, created_at: NOW }, blocked: 'PAYMENT_PENDING', paused_staff: [{ user_id: U(33), role: 'guide', email: 'guide@example.com' }] },
    start: { campaign_id: a.p_args.campaign_id, expires_at: LATER },
    cancel: { campaign_id: a.p_args.campaign_id, cancelled: true },
    accept: { campaign_id: C, accepted: true, staff_paused: 1 },
    decline: { campaign_id: C, declined: true },
    'staff-confirm': { campaign_id: a.p_args.campaign_id, user_id: a.p_args.user_id, decided: 'confirmed' },
    'staff-drop': { campaign_id: a.p_args.campaign_id, user_id: a.p_args.user_id, decided: 'dropped' },
    'past-receipts': { receipts: [{ order_id: ORDER, campaign_id: C, campaign_name: 'מלחמת השבטים', plan: 'regular', kind: 'campaign', amount_agorot: 19900, state: 'VERIFIED', paid_at: NOW, created_at: NOW, provider_reference: 'GROW-123', transferred_at: NOW }] },
  } as A)[a.p_op],
  // ---- participant kit: mission rules (R59), private standing, private proof photos ----
  gm_r59_admin_mission_rules: () => ({ policy: { retention_days_after_end: 30 }, rules: [{ mission_id: M, kind: 'GROUP', steps: 1, target: 50, requires: [], version: 2, done: null, groups: [{ group_id: G, done: 12 }] }] }),
  gm_r59_save_mission_rules: (a) => ({ mission_id: a.p_mission, configured: true, changed: true, kind: a.p_rules.kind, steps: a.p_rules.steps, target: a.p_rules.target, requires: a.p_rules.requires, version: a.p_version + 1 }),
  gm_r59_participant_missions: () => ({ group_id: G, rules: [{ mission_id: M, kind: 'SOLO', steps: 3, target: null, requires: [], done: 2, pending: 1, unlocked: true, complete: false, group_done: null, shared_done: null }] }),
  gm_participant_achievements: () => ({ available: true, levels_enabled: true, streaks_enabled: true, level: 3, approved_points: 120, streak_days: 4, last_activity_day: '2026-12-20' }),
  gm_participant_private_rank: () => ({ available: true, rank: 3, participants: 31, approved_points: 120, tied_at_rank: 1, privacy_mode: 'SELF_ONLY' }),
  gm_proof_read: (a) => ({ key: `proofs/${a.p_campaign}/${U(97)}.png`, hash: createHash('sha256').update(PROOF_PNG).digest('hex'), bytes: PROOF_PNG.length }),
  gm_r59_proof_settings: (a) => ({ delete_on_reject: a.p_delete_on_reject ?? false, version: (a.p_version ?? 0) + (a.p_delete_on_reject === null ? 0 : 1), retention_days_after_end: 30, changed: a.p_delete_on_reject !== null }),
  // ---- Claude drafts inbox (R66): gm_r66_draft_json ----
  gm_r66_drafts_list: (a) => ({ campaign_id: a.p_campaign, role: 'owner', drafts: [{ ...MCP_DRAFT(a.p_campaign), mine: true }] }),
  gm_r66_draft_decide: (a) => ({ ...MCP_DRAFT(C), id: a.p_draft, status: a.p_op, applied_ref: a.p_ref, decided_at: NOW, changed: true }),
  // ---- commerce (R60): gm_r60_owner_commerce by p_action, keys as r60_commerce_admin_candidate.sql builds them ----
  gm_r60_owner_commerce: (a) => ({
    purchases: { items: [{ order_id: ORDER, campaign_id: C, campaign_name: 'מלחמת השבטים', plan_code: 'extended', kind: 'FULL', list_price_agorot: 29900, discount_basis_points: 2000, amount_agorot: 23920, state: 'PENDING', created_at: NOW, verified_at: null,
      redeemed: false, redemption_kind: null, applied_at: null, deadline_at: null, activate_by: null, late_until: null, pay_url: 'https://pay.grow.test/p/link_1', cancellable: true, request: { id: U(98), kind: 'REFUND', status: 'OPEN' } }], next_before: null },
    'cancel-pending': { order_id: a.p_args.order_id, state: 'CANCELLED', replayed: false },
    'service-request': { request_id: a.p_args.request_id, status: 'OPEN', replayed: false },
    'service-requests': [{ id: U(98), kind: 'REFUND', status: 'IN_PROGRESS', message: 'בקשה להחזר', reply: 'בטיפול', order_id: ORDER, campaign_id: C, campaign_name: 'מלחמת השבטים', created_at: NOW, updated_at: NOW }],
    'coupon-apply': { status: 'applied', basis_points: 2000, expires_at: LATER, codes: [] },
    'org-plan': [{ organization_id: U(20), organization_name: 'סניף מרכז', basis_points: 1500, campaign_quota: 5, claimed: 1, expires_at: LATER, active: true, campaigns: [C] }],
    'org-claim': { status: 'applied', basis_points: 1500, expires_at: LATER, codes: [] },
  } as A)[a.p_action],
  gm_r60_public_prices: () => [{ code: 'extended', amount_agorot: 29900, version: 1 }, { code: 'regular', amount_agorot: 19900, version: 1 }, { code: 'upgrade', amount_agorot: 10000, version: 1 }],
  // ---- operator console (R60/R68): gm_r60_admin by p_action; list actions return to_jsonb(row) of the r60 tables ----
  gm_s46_operator: () => true,
  gm_r60_admin: (a) => ({
    customers: { items: [{ organization_id: U(20), name: 'סניף מרכז', owner_id: U(1), email: 'owner@example.com', created_at: NOW, campaigns: 2, live: 1, paid_agorot: 19900, suspended: false, open_requests: 1, agreement_bp: 1500 }], next_offset: null },
    customer: { organization_id: a.p_args.organization_id, name: 'סניף מרכז', owner_id: U(1), email: 'owner@example.com', created_at: NOW, suspended: false,
      campaigns: [{ id: C, name: 'מלחמת השבטים', status: 'LIVE', plan_code: 'regular', created_at: NOW, participants: 31 }],
      orders: [{ order_id: ORDER, campaign_id: C, plan_code: 'regular', kind: 'FULL', amount_agorot: 19900, state: 'VERIFIED', created_at: NOW, verified_at: NOW, redeemed: true }],
      requests: [{ id: U(98), kind: 'REFUND', status: 'OPEN', created_at: NOW }],
      agreement: { organization_id: a.p_args.organization_id, basis_points: 1500, campaign_quota: 5, claimed: 1, expires_at: LATER, note: 'הסכם רשת', version: 2, updated_by: U(1), updated_at: NOW } },
    purchases: { items: [{ order_id: ORDER, campaign_id: C, campaign_name: 'מלחמת השבטים', organization_id: U(20), organization_name: 'סניף מרכז', plan_code: 'regular', kind: 'FULL', list_price_agorot: 19900, discount_basis_points: 0, amount_agorot: 19900, state: 'VERIFIED', created_at: NOW, verified_at: NOW, redeemed: false, deadline_at: null, activate_by: LATER }], next_offset: 50 },
    exceptions: [{ id: X, provider_reference: 'grow:abc123', order_id: ORDER, campaign_id: C, link_id: 'link_1', amount_agorot: 19900, reason: 'DUPLICATE_PAYMENT', status: 'OPEN', note: null, resolved_at: null, created_at: NOW }],
    'exception-resolve': { id: a.p_args.id, status: a.p_args.status, reason: a.p_args.reason, order_id: ORDER, amount_agorot: 19900 },
    support: [{ id: X, organization_id: U(20), organization_name: 'סניף מרכז', campaign_id: C, campaign_name: 'מלחמת השבטים', order_id: ORDER, kind: 'REFUND', message: 'בקשה להחזר', status: 'OPEN', reply: null, policy_version: 'refund-2026-12', version: 1, created_at: NOW, updated_at: NOW, order: { state: 'VERIFIED', amount_agorot: 19900, plan_code: 'regular', redeemed: false } }],
    'support-update': { id: a.p_args.id, status: a.p_args.status, kind: 'REFUND', order_id: ORDER, version: a.p_args.version + 1 },
    incidents: [INCIDENT()],
    'incident-save': INCIDENT({ title: a.p_args.title, severity: a.p_args.severity, status: a.p_args.status, note: a.p_args.note, version: (a.p_args.version ?? 0) + 1 }),
    anomalies: { abandoned_orders: [{ order_id: ORDER, campaign_id: C, created_at: NOW, amount_agorot: 19900 }], activation_closing: [{ order_id: ORDER, campaign_id: C, activate_by: LATER }], activation_overdue: [{ order_id: ORDER, campaign_id: C, late_until: LATER }],
      payment_exceptions: 1, capacity_near: [{ campaign_id: C, participants: 95, limit: 100 }], submission_bursts: [{ campaign_id: C, last_hour: 240 }], snapshot_failing: [{ campaign_id: C, failures: 3 }], suspended_with_live: 0 },
    coupons: [{ id: X, code: 'HANUKKAH26', basis_points: 2000, applies_to: ['regular', 'extended'], max_redemptions: 100, redeemed: 4, expires_at: LATER, active: true, note: 'מבצע חנוכה', version: 1, created_at: NOW, updated_at: NOW }],
    'coupon-save': { id: X, code: a.p_args.code ?? 'HANUKKAH26', basis_points: a.p_args.basis_points, applies_to: a.p_args.applies_to, max_redemptions: a.p_args.max_redemptions, expires_at: a.p_args.expires_at, active: a.p_args.active, version: a.p_args.version + 1, reason: a.p_args.reason },
    agreements: [{ organization_id: U(20), basis_points: 1500, campaign_quota: 5, claimed: 1, expires_at: LATER, note: 'הסכם רשת', version: 2, updated_at: NOW, organization_name: 'סניף מרכז' }],
    'agreement-save': { organization_id: a.p_args.organization_id, basis_points: a.p_args.basis_points, campaign_quota: a.p_args.campaign_quota, expires_at: a.p_args.expires_at, version: a.p_args.version + 1, reason: a.p_args.reason },
    entitlements: { grants: [{ campaign_id: C, campaign_name: 'מלחמת השבטים', plan_code: 'regular', days: 7, deadline_at: LATER, reason: 'פיצוי על תקלה', created_at: NOW }], agreements: 1, coupons_active: 2, discounts_active: 3 },
    load: { at: NOW, submissions_1h: 12, submissions_24h: 140, pending_reports: 6, joins_24h: 9, active_runs: 3, snapshot_due: 1, snapshot_leased: 0, payments_pending: 2, database_bytes: 123456789 },
    jobs: { snapshot: [{ campaign_id: C, campaign_name: 'מלחמת השבטים', failures: 3, next_due_at: LATER, published_at: NOW, updated_at: NOW }], cron: [{ job: 'snapshot-publisher', status: 'failed', start_time: NOW, message: 'timeout' }], cron_state: 'read' },
    audit: [{ id: X, actor_id: U(1), action: 'customer.viewed', metadata: { organization_id: U(20) }, created_at: NOW }],
    status: { at: NOW, incidents: [{ id: X, title: 'איטיות בדיווחים', severity: 'minor', status: 'investigating', updated_at: NOW }], snapshot_failures: 1, snapshot_due: 2, verified_unapplied: 1, payment_exceptions: 1, support_open: 2, catalog_functions: 700 },
    'price-save': { code: a.p_args.code, amount_agorot: a.p_args.amount_agorot, version: a.p_args.version + 1, reason: a.p_args.reason },
  } as A)[a.p_action],
  gm_r27_approve_raffle: (a) => ({ campaign_id: a.p_campaign, prize_name: a.p_prize, terms_sha256: sha(a.p_terms), approved: true }),
}
const OPS_TOTALS = { participants: 31, active_participants: 22, reports: 140, pending: 6, approved: 120, rejected: 14, points: 1980, last_report_at: NOW, dormant_participants: 4 }
const RULE = (over: A = {}): A => ({ id: X, name: 'פתיחה', trigger: 'campaign_start', trigger_params: {}, action: 'show_banner', action_params: { text: 'ברוכים הבאים' }, active: true, version: 1, fired_count: 2, last_fired_at: NOW, created_at: NOW, ...over })
const MCP_DRAFT = (campaign: string | null): A => ({ id: X, campaign_id: campaign, kind: 'automations', title: 'כללי פתיחה', summary: 'שלושה כללים', prompt: 'תכין אוטומציות', payload: { rules: [] }, status: 'pending', applied_ref: null, created_at: NOW, decided_at: null, mine: true })
const INCIDENT = (over: A = {}): A => ({ id: X, title: 'איטיות בדיווחים', severity: 'minor', status: 'investigating', note: 'בבדיקה', opened_by: U(1), updated_by: U(1), version: 1, created_at: NOW, updated_at: NOW, resolved_at: null, ...over })
const TEH = (over: A = {}): A => ({ enabled: true, mode: 'both', round: 1, books_done: 0, read: 40, reading: 3, free: 107, ...over })
const WHEEL = [{ label: '5', points: 5 }, { label: '10', points: 10 }, { label: 'שוב', points: 0 }, { label: '20', points: 20 }]
const sha = (x: string) => createHash('sha256').update(x).digest('hex')
export const RAFFLE_DAY = '2026-12-21'
export const RAFFLE_PLAN = { intro: 'הגרלה בין כל מי שמשתתף במבצע. כל משימה מאושרת היא כרטיס, והזוכים יקבלו הודעה מהמארגנים.', daily: { [RAFFLE_DAY]: ['כרטיס לסרט'] }, final: ['אופניים', 'כרטיס לסרט'], allTickets: false }
export const RAFFLE_RULES = buildRules(RAFFLE_PLAN)
/** one AWARDED draw whose sample passes validRaffleSample: entropy 0x..07 over n tickets selects index 7 */
const AWARD = (prize: string, n: number): A => ({ prize, state: 'AWARDED', winning_claim_id: U(88 + (n % 7)), winner_alias: 'דני', eligible_tickets: n, selected_index: 7, entropy_hex: '0000000000000007' })
export const CITY_ROW = (over: A = {}): A => ({ id: CITY, slug: 'city-abcde12345', name: 'עיר של חסד', city_name: 'ירושלים', mode: 'schools', metric: 'points', impact_unit: null, normalization: 'none', min_participants: 10, goal_amount: null, description: 'כל העיר יחד', starts_at: NOW, ends_at: LATER, status: 'DRAFT', phase: 'UPCOMING', version: 1, units: 1, requests: 1, ...over })
export const CITY_BOARD = (): A => ({ units: [{ key: X, name: 'סניף מרכז', kind: 'school', participants: 30, points: 410, approved: 52, impact: 0, value: 410, score: 410, rank: 1, population: 120, pending: false }], totals: { units: 1, participants: 30, points: 410, approved: 52, impact: 0, value: 410 }, goal: null })
export const DOC = makeDocument({ type: 'achievement', metrics: [], title: 'מלחמת השבטים', headline: 'כל הכבוד' })
export const SHOP_ITEM = { id: ITEM, name: 'כרטיס לסרט', description: 'הקרנה בסניף', points: 30, stock: 5, available: 5, active: true, version: 1, per_profile_limit: 1, category: 'experience' }
export const BOX = (over: A = {}): A => ({ id: B, version: 1, design: 'gift', title: 'הפתעה', teaser: 'מה יש בפנים?', mode: 'all', weights: null, rewards: [{ kind: 'points', amount: 10 }, { kind: 'greeting', text: 'כל הכבוד' }], trigger: { kind: 'points', value: 100 }, prize_stock: null, prize_reserved: 0, max_grants: null, granted_count: 4, opened_count: 2, codes_total: 0, codes_left: 0, active: true, created_at: NOW, updated_at: NOW, ...over })
/** gm_r72_quiz_json of the sample quiz (the shape quizInput accepts, as the save stores it). */
export const QUIZ_ROW = (over: A = {}): A => ({ ...quizInput({ title: SAMPLE_QUIZ.title, description: SAMPLE_QUIZ.description, cover_emoji: SAMPLE_QUIZ.coverEmoji, scheduled_at: null, settings: SAMPLE_QUIZ.settings, questions: SAMPLE_QUIZ.questions }), id: Q, campaign_id: C, version: 1, updated_at: NOW, ...over })
export const QUIZ_PLAYERS = [{ id: P, name: 'דני', avatar: 'lion.1.2', teamId: null, removed: false }, { id: U(65), name: 'רותי', avatar: 'cat.2.3', teamId: null, removed: false }]
/** to_jsonb(gm_r72_runs) minus public_view and created_by, with the R76 columns. */
export const RUN_ROW = (over: A = {}): A => {
  const z = QUIZ_ROW()
  return { id: X, quiz_id: Q, campaign_id: C, code: '123456', practice: false, title: z.title, settings: z.settings, questions: E.freezeQuestions(quizOutOf(z), 'seed'), state: 'LOBBY', version: 1, q: 0, opened_at: null, ends_at: null, paused_from: null, paused_remaining_ms: null, locked: false, state_at: NOW, host: { name: 'המנחה', avatar: 'star.4.1' }, media: { mode: 'none', live: false, micOn: false }, last_request: null, awarded_at: null, created_at: NOW, shown: 0, fx: null, ...over }
}
const quizOutOf = (z: A) => ({ id: z.id, campaignId: z.campaign_id, title: z.title, description: z.description, coverEmoji: z.cover_emoji, scheduledAt: z.scheduled_at, settings: z.settings, questions: z.questions, version: z.version, updatedAt: z.updated_at })
export const PUBLIC_VIEW = () => { const r = runOf(RUN_ROW(), QUIZ_PLAYERS); return E.publicView(r, Date.parse(NOW), { standings: [], before: null, dist: null, players: 2, lobby: QUIZ_PLAYERS.map((p) => ({ name: p.name, avatar: p.avatar })), answeredNow: 0 }) }
/** gm_r72_state_of */
const STATE_OF = () => ({ public: PUBLIC_VIEW(), me: { player: { name: 'דני', avatar: 'lion.1.2', removed: false }, answers: [], standing: null, rank: null, award: null }, now: Date.parse(NOW), players: 2, lobby: QUIZ_PLAYERS.map((p) => ({ name: p.name, avatar: p.avatar })) })
