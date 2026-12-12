# GiveMitz design contract (one page)

Source of truth: the home page and the dashboard Overview tab. Values live in `src/styles/tokens.css`; components in
`src/components/ui` (`kit.tsx`, `Button.tsx`, `ui.css`; their styles in `src/styles/system.css`). Nothing here is new:
it records what those two screens already use. Gate: `node scripts/check-design-tokens.mjs` (runs in `npm test`).

| Area | Rule |
|---|---|
| Type | One family: `var(--font-sans)` (numbers `--font-num`, wordmark `--font-logo`). Flyer/design fonts appear only inside the flyer canvas, never in the UI. Scale: `--fs-display` 42–86 · `--fs-h2` 34–58 · screen title (`.ui-page-head h1`) 26–38 · `--fs-h3` 21–26 · card title 18 · `--fs-lead` 17.5–20 · `--fs-body` 17 · UI text 15–16 · `--fs-sm` 15 · `--fs-xs` 13. Weights by role: `--fw-text` 400, `--fw-meta` 500, `--fw-ui` 600, `--fw-head` 700 (light 300 only for display lines). Line heights `--lh-display/head/title/text`. |
| Spacing | `--sp-1…12` = 4 · 8 · 12 · 16 · 20 · 24 · 32 · 40 · 48. Card padding `--card-pad` (18–26). Stack gap 16 (`.ui-stack`). Page: `--page-top` / `--page-bottom`, side `--gutter`. |
| Radius | `--r-2xs` 4 (bars) · `--r-btn` 6 (marketing button) · `--r-xs` 8 · `--r-sm` 10 (inputs, app buttons) · `--r-md` 12 · `--r` 16 (cards) · `--r-lg` 24 (large cards, sheets) · `--r-xl` 32 (bands) · `--r-device` 40 · `--r-pill` · `--r-round`. In-between values snap to the nearest step. No `px` radius outside tokens.css. |
| Shadow | `--sh-1` resting card · `--sh-2` raised / hover · `--sh-3` dialogs and sheets. Soft and low, no glows. |
| Colour | Surfaces `--paper` (page), `--white` (cards), `--line` / `--line-2`, dark `--ink`, `--ink-deep`. Text `--text`, `--text-2`, `--muted` (`--muted-2` large only). Brand `--spark` (fill) / `--spark-ink` (text) / `--spark-soft`. Status: ok = spark, warn = `--sun` / `--sun-soft` / `--sun-ink`, info = `--sky*`, danger = `--coral` / `--danger-ink` / `--danger-deep` / `--danger-line`. Text on colour fills `--on-color`. Focus `--focus`. Ranking `--medal-1/2/3`. Box room `--box-*` (glows from the owner's chest art, boxes only). Third-party look-alikes only in their previews: `--wa*` (WhatsApp), `--serp-*` (Google). Translucent: `rgb(var(--ink-rgb) / a)`. No hex outside tokens.css; campaign theme templates (`.tpl-*`) keep their own palette, each theme listed with its files and a reason under `themes` in `scripts/design-tokens-allow.json` (the gate fails on an unlisted theme or file). Boxes and city may be playful, but only with these colours. |
| Buttons | App: `<Btn>` — `primary` (main action, one per view), `dark` (strong secondary), `ghost` (secondary), `soft` (quiet), `danger` (destructive), `wa` (share to WhatsApp); sizes sm 40 · md 48 · lg 56. Icon only: `<IconBtn label>`. Text action: `.ui-link`. Marketing pages: `<Button>` (`.btn`, chevron). Never a self-styled raw `<button>`. |
| Cards | `.ui-card` (white, `--r-lg`, `--sh-1`, `--card-pad`), `.ui-card--line` for flat lists, head = `.ui-card__title` + `.ui-card__sub`. Inner boxes `.ui-inset`, key numbers `.ui-facts` / `.ui-stat`. |
| Inputs | `<Field label hint error>` + `.ui-input` / `.ui-select` / `.ui-textarea` (50 high, `--r-sm`, 1.5 px `--line-input`, focus `--ring`). Choices: `<Seg>` (2–4), `.ui-chip` (many), `.ui-tile` (pressable cards). |
| Toggles | `<Toggle label>` (`role=switch`, 46×28). |
| Tabs | Page tabs `<Tabs>` (underline in `--spark`), inner tabs `<SubTabs>` (pill group). Keyboard: arrows / Home / End. |
| Screen frame | `<AppBar>` (logo start, one `<BackLink>` at the end) → `<main class="ui-page">` (content width `--page-w` 980, forms `ui-page--narrow` 720) → `<PageHead eyebrow title sub actions>`. The dashboard keeps its side nav; the studio editor may be full screen, but its bars and panels use these same parts. |
| States | Empty: `<Empty icon title action>`. Loading: `<Skel>` blocks in the final layout, `aria-busy`. Error in place: `<Banner tone="danger" action={retry}>`; whole screen: `<StateScreen>`. Toasts `useToast()`. Offline `<NetPill>`. |
| Icons | lucide-react, default stroke 2, 18 px in buttons and tabs, 19 in icon buttons, 20 in banners; `aria-hidden` when next to text. |
| Motion | `--ease-out` for entrances and lifts, `--ease-io` for loops; `--dur-fast` .2s colour/border, `--dur` .35s lifts/toggles, `--dur-slow` .9s fills. Every animation stops under `prefers-reduced-motion`. |
| Voice | Hebrew, short and warm, no technical terms (no "Control", "API", "token" in the UI). RTL with logical properties (`inline-start/end`, `margin-inline`). |

Exceptions: `scripts/design-tokens-allow.json` (short, one reason each).
