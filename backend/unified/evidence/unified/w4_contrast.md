# W4 — colour contrast (static, computed), 2026-12-10

Computed with WCAG 2.x relative luminance by `scripts/contrast-audit.py` (re-run: `python3 scripts/contrast-audit.py`).
No browser: rule pairs are only checked where ONE CSS rule sets both the text colour and a solid background; text that
inherits its background from a parent needs layout and is not covered. Thresholds: 4.5:1 text, 3:1 large text
(>= 24px or >= 18.66px bold) and non-text (WCAG 1.4.11).

## Changes made for contrast (files owned by w4)
| what | before | after |
|---|---|---|
| marketing `.btn--primary` text on teal, hover | `--text` on `--brand-btn-hover` 3.87 | `--on-color` 5.03 (6.13 at rest) |
| home features/how buttons on teal (`.fv__bulk-btn`, `.fv__yes`, `.fv__pcta`, `.wz__next.is-final`) | `--ink` on `--spark` 4.31 | `--on-color` 6.13 |
| final CTA card (white text on teal) | #0c8d77: 4.12; small text at 86% white 3.46 | `--spark-deep` #087260: 5.86; 92% white 5.2 |
| home "how it works" upcoming step numbers (30px bold) | #c3c8d2 on paper 1.56 | `--muted-2` 3.16 (large text) |
| wizard mock counter `/4` (16px) | #b5bbc7 1.93 | `--muted` 5.23 |
| focus ring | `--sky` 2.40 on dark sections | `--focus` #4a84ff: 3.1-4.4 on white, paper, ink, ink-deep, tints; white inside the teal CTA |
| text fields, switches (outline = only boundary) | `--line` #e1e5eb 1.26 | `--line-input` #8a93a0 3.11; focused field `--spark-ink` 5.86 |

### Design-system token pairs

| text token | value | on surface | value | ratio | AA normal (4.5) | AA large (3.0) | used for |
|---|---|---|---|---|---|---|---|
| `--text` | #2f3846 | `--paper` | #f5f7f9 | 11.02 | PASS | PASS | body text on page |
| `--text` | #2f3846 | `--white` | #ffffff | 11.83 | PASS | PASS | body text on cards |
| `--text-2` | #4b5566 | `--paper` | #f5f7f9 | 7.01 | PASS | PASS | secondary text |
| `--text-2` | #4b5566 | `--white` | #ffffff | 7.53 | PASS | PASS | secondary text on cards |
| `--muted` | #5f6878 | `--paper` | #f5f7f9 | 5.23 | PASS | PASS | hints, captions |
| `--muted` | #5f6878 | `--white` | #ffffff | 5.62 | PASS | PASS | hints on cards |
| `--muted` | #5f6878 | `--line-2` | #edf0f4 | 4.91 | PASS | PASS | tab text on sub-tab rail |
| `--muted-2` | #838c9a | `--paper` | #f5f7f9 | 3.16 | fail | PASS | LARGE quiet numbers only |
| `--muted-2` | #838c9a | `--white` | #ffffff | 3.40 | fail | PASS | LARGE quiet numbers only |
| `--ink` | #343e4e | `--white` | #ffffff | 10.80 | PASS | PASS | headings, ghost buttons |
| `--ink` | #343e4e | `--paper` | #f5f7f9 | 10.05 | PASS | PASS | headings on page |
| `--white` | #ffffff | `--ink` | #343e4e | 10.80 | PASS | PASS | dark buttons, dark sections |
| `--muted-on-ink` | #b4bcc9 | `--ink` | #343e4e | 5.64 | PASS | PASS | secondary text on dark |
| `--muted-on-ink` | #b4bcc9 | `--ink-2` | #3c4758 | 4.91 | PASS | PASS | secondary text on dark panels |
| `--on-color` | #1f2530 | `--spark` | #16b89d | 6.13 | PASS | PASS | primary buttons |
| `--on-color` | #1f2530 | `--brand-btn-hover` | #13a68d | 5.03 | PASS | PASS | primary button hover |
| `--on-color` | #1f2530 | `--sun` | #ffc933 | 10.00 | PASS | PASS | sun badges, demo badge |
| `--ink` | #343e4e | `--sun` | #ffc933 | 7.02 | PASS | PASS | demo badge |
| `--on-color` | #1f2530 | `--coral` | #ff5a6e | 5.08 | PASS | PASS | counter bubbles |
| `--spark-ink` | #087260 | `--white` | #ffffff | 5.86 | PASS | PASS | teal text |
| `--spark-ink` | #087260 | `--spark-soft` | #e2f6f1 | 5.21 | PASS | PASS | teal badge |
| `--spark-ink` | #087260 | `--paper` | #f5f7f9 | 5.45 | PASS | PASS | teal text on page |
| `--white` | #ffffff | `--spark-deep` | #087260 | 5.86 | PASS | PASS | final CTA card |
| `--sun-ink` | #7a5600 | `--sun-soft` | #fff6dc | 6.16 | PASS | PASS | warning badge, demo bar |
| `--sky-ink` | #1d4fd1 | `--sky-soft` | #e8efff | 5.89 | PASS | PASS | info badge |
| `--sky-deep` | #173a91 | `--sky-soft` | #e8efff | 8.89 | PASS | PASS | info banner |
| `--ok-deep` | #075c4d | `--spark-soft` | #e2f6f1 | 7.06 | PASS | PASS | success banner |
| `--danger-ink` | #c0263a | `--white` | #ffffff | 5.87 | PASS | PASS | errors, danger button |
| `--danger-ink` | #c0263a | `--coral-soft` | #ffeef0 | 5.24 | PASS | PASS | danger badge |
| `--danger-deep` | #7d1424 | `--coral-soft` | #ffeef0 | 9.38 | PASS | PASS | danger banner |
| `--white` | #ffffff | `--danger-deep` | #7d1424 | 10.51 | PASS | PASS | error toast |
| `--coral-ink` | #c42b40 | `--white` | #ffffff | 5.58 | PASS | PASS | coral text |
| `--on-wa` | #0d2b18 | `--wa` | #25d366 | 7.70 | PASS | PASS | WhatsApp button |
| `--text` | #2f3846 | `--sun-soft` | #fff6dc | 10.97 | PASS | PASS | demo banner |
| `--white` | #ffffff | `--sky` | #2f6bff | 4.50 | fail | PASS | white on sky (avoid for text) |
| `--on-color` | #1f2530 | `--sky` | #2f6bff | 3.42 | fail | PASS | dark on sky (avoid for small text) |

### Non-text contrast (WCAG 1.4.11, needs 3:1)

| colour | value | against | value | ratio | 3:1 | used for |
|---|---|---|---|---|---|---|
| `--line-input` | #8a93a0 | `--white` | #ffffff | 3.11 | PASS | text field / switch outline |
| `--spark-ink` | #087260 | `--white` | #ffffff | 5.86 | PASS | focused field outline |
| `--coral` | #ff5a6e | `--white` | #ffffff | 3.03 | PASS | invalid field outline |
| `--focus` | #4a84ff | `--white` | #ffffff | 3.48 | PASS | focus ring on white |
| `--focus` | #4a84ff | `--paper` | #f5f7f9 | 3.24 | PASS | focus ring on page |
| `--focus` | #4a84ff | `--ink` | #343e4e | 3.10 | PASS | focus ring on dark sections |
| `--focus` | #4a84ff | `--ink-deep` | #1f2530 | 4.42 | PASS | focus ring on deepest slate |
| `--focus` | #4a84ff | `--spark-soft` | #e2f6f1 | 3.10 | PASS | focus ring on teal tint |
| `--focus` | #4a84ff | `--sky-soft` | #e8efff | 3.02 | PASS | focus ring on blue tint |
| `--white` | #ffffff | `--spark-deep` | #087260 | 5.86 | PASS | focus ring inside the final CTA card |
| `--spark` | #16b89d | `--ink` | #343e4e | 4.31 | PASS | shirt-entrance focus on dark |
| `--line` | #e1e5eb | `--white` | #ffffff | 1.26 | n/a | card hairline (decorative, not required) |

### Campaign template palettes (.tpl-*)

| template | text | value | surface | value | ratio | result | used for |
|---|---|---|---|---|---|---|---|
| branch | `--hero-fg` | #ffffff | `--hero-bg` | #2c3544 | 12.35 | PASS (needs 3.0) | hero title |
| branch | `--hero-sub` | #b4bcc9 | `--hero-bg` | #2c3544 | 6.46 | PASS (needs 4.5) | hero subtitle |
| branch | `--tx` | #343e4e | `--pg` | #f2f4f7 | 9.80 | PASS (needs 4.5) | page text |
| branch | `--tx2` | #4b5566 | `--pg` | #f2f4f7 | 6.83 | PASS (needs 4.5) | page secondary |
| branch | `--tx` | #343e4e | `--sf` | #ffffff | 10.80 | PASS (needs 4.5) | card text |
| branch | `--tx2` | #4b5566 | `--sf` | #ffffff | 7.53 | PASS (needs 4.5) | card secondary |
| branch | `--on-accent` | #1f2530 | `--accent` | #16b89d | 6.13 | PASS (needs 4.5) | accent button |
| happy | `--hero-fg` | #1f2530 | `--hero-bg` | #ffc933 | 10.00 | PASS (needs 3.0) | hero title |
| happy | `--hero-sub` | #5a4300 | `--hero-bg` | #ffc933 | 6.10 | PASS (needs 4.5) | hero subtitle |
| happy | `--tx` | #343e4e | `--pg` | #fff8e4 | 10.18 | PASS (needs 4.5) | page text |
| happy | `--tx2` | #4b5566 | `--pg` | #fff8e4 | 7.10 | PASS (needs 4.5) | page secondary |
| happy | `--tx` | #343e4e | `--sf` | #ffffff | 10.80 | PASS (needs 4.5) | card text |
| happy | `--tx2` | #4b5566 | `--sf` | #ffffff | 7.53 | PASS (needs 4.5) | card secondary |
| happy | `--on-accent` | #1f2530 | `--accent` | #ff5a6e | 5.08 | PASS (needs 4.5) | accent button |
| luxury | `--hero-fg` | #efe4c8 | `--hero-bg` | #121418 | 14.58 | PASS (needs 3.0) | hero title |
| luxury | `--hero-sub` | #b9ab86 | `--hero-bg` | #121418 | 8.11 | PASS (needs 4.5) | hero subtitle |
| luxury | `--tx` | #efe4c8 | `--pg` | #0f1114 | 14.95 | PASS (needs 4.5) | page text |
| luxury | `--tx2` | #a99c7c | `--pg` | #0f1114 | 6.96 | PASS (needs 4.5) | page secondary |
| luxury | `--tx` | #efe4c8 | `--sf` | #191c21 | 13.50 | PASS (needs 4.5) | card text |
| luxury | `--tx2` | #a99c7c | `--sf` | #191c21 | 6.29 | PASS (needs 4.5) | card secondary |
| luxury | `--on-accent` | #16181d | `--accent` | #d6b25e | 8.79 | PASS (needs 4.5) | accent button |
| night | `--hero-fg` | #f3f5ff | `--hero-bg` | #101a3d | 15.61 | PASS (needs 3.0) | hero title |
| night | `--hero-sub` | #a9b4dd | `--hero-bg` | #101a3d | 8.29 | PASS (needs 4.5) | hero subtitle |
| night | `--tx` | #eef1ff | `--pg` | #0b1431 | 16.11 | PASS (needs 4.5) | page text |
| night | `--tx2` | #a3aed6 | `--pg` | #0b1431 | 8.27 | PASS (needs 4.5) | page secondary |
| night | `--tx` | #eef1ff | `--sf` | #15214a | 13.84 | PASS (needs 4.5) | card text |
| night | `--tx2` | #a3aed6 | `--sf` | #15214a | 7.11 | PASS (needs 4.5) | card secondary |
| night | `--on-accent` | #1a1400 | `--accent` | #ffc933 | 11.94 | PASS (needs 4.5) | accent button |
| garden | `--hero-fg` | #f6f3e8 | `--hero-bg` | #2f5d50 | 6.75 | PASS (needs 3.0) | hero title |
| garden | `--hero-sub` | #c7d8c9 | `--hero-bg` | #2f5d50 | 5.03 | PASS (needs 4.5) | hero subtitle |
| garden | `--tx` | #24372f | `--pg` | #f4f1e7 | 11.18 | PASS (needs 4.5) | page text |
| garden | `--tx2` | #5a6b61 | `--pg` | #f4f1e7 | 5.01 | PASS (needs 4.5) | page secondary |
| garden | `--tx` | #24372f | `--sf` | #fffdf7 | 12.42 | PASS (needs 4.5) | card text |
| garden | `--tx2` | #5a6b61 | `--sf` | #fffdf7 | 5.56 | PASS (needs 4.5) | card secondary |
| garden | `--on-accent` | #1f2a20 | `--accent` | #f2a541 | 7.26 | PASS (needs 4.5) | accent button |
| goodday | `--hero-fg` | #ffffff | `--hero-bg` | #a8105a | 7.27 | PASS (needs 3.0) | hero title |
| goodday | `--hero-sub` | #ffd6e8 | `--hero-bg` | #a8105a | 5.56 | PASS (needs 4.5) | hero subtitle |
| goodday | `--tx` | #3a0f2a | `--pg` | #fff4f9 | 15.26 | PASS (needs 4.5) | page text |
| goodday | `--tx2` | #7a4a63 | `--pg` | #fff4f9 | 6.55 | PASS (needs 4.5) | page secondary |
| goodday | `--tx` | #3a0f2a | `--sf` | #ffffff | 16.38 | PASS (needs 4.5) | card text |
| goodday | `--tx2` | #7a4a63 | `--sf` | #ffffff | 7.03 | PASS (needs 4.5) | card secondary |
| goodday | `--on-accent` | #4a0a2b | `--accent` | #ffd23f | 10.62 | PASS (needs 4.5) | accent button |
| blank | `--hero-fg` | #343e4e | `--hero-bg` | #ffffff | 10.80 | PASS (needs 3.0) | hero title |
| blank | `--hero-sub` | #5f6878 | `--hero-bg` | #ffffff | 5.62 | PASS (needs 4.5) | hero subtitle |
| blank | `--tx` | #343e4e | `--pg` | #ffffff | 10.80 | PASS (needs 4.5) | page text |
| blank | `--tx2` | #4b5566 | `--pg` | #ffffff | 7.53 | PASS (needs 4.5) | page secondary |
| blank | `--tx` | #343e4e | `--sf` | #ffffff | 10.80 | PASS (needs 4.5) | card text |
| blank | `--tx2` | #4b5566 | `--sf` | #ffffff | 7.53 | PASS (needs 4.5) | card secondary |
| blank | `--on-accent` | #1f2530 | `--accent` | #16b89d | 6.13 | PASS (needs 4.5) | accent button |

### CSS rules that set both text colour and a solid background: 186 checked, 9 below threshold

| file | selector | text | bg | ratio | needs | note |
|---|---|---|---|---|---|---|
| src/pages/campaign/campaign-page.css | `.tpl-luxury .clk__cells span`  | #f1e3bd | #fdfaf5 | 1.23 | 4.5 | bg translucent, assumed over white |
| src/pages/campaign/campaign-page.css | `.gs__pct.is-over`  | #ffffff | #7cb518 | 2.48 | 4.5 |  |
| src/pages/campaign/group-page.css | `.gp__back`  | #ffffff | #ffffff | 1.00 | 4.5 | bg translucent, assumed over white |
| src/pages/campaign/group-page.css | `.gp__ctas .cp__share`  | #ffffff | #ffffff | 1.00 | 4.5 | bg translucent, assumed over white |
| src/pages/dashboard/dashboard.css | `.dsh__bnav i` (@media (max-width: 760px)) | #ffffff | #ff5a6e | 3.03 | 4.5 |  |
| src/pages/dashboard/dashboard.css | `.dsh__snav i` (@media (min-width: 1024px)) | #ffffff | #ff5a6e | 3.03 | 4.5 |  |
| src/pages/dashboard/dashboard.css | `.cal__d.is-today > span`  | #ffffff | #ff5a6e | 3.03 | 4.5 |  |
| src/pages/home/aud.css | `.aud__phone`  | #1f2530 | #1f2530 | 1.00 | 4.5 |  |
| src/pages/start/start.css | `.st__go:disabled`  | #5f6878 | #e1e5eb | 4.44 | 4.5 |  |


## Reading the rule table
- `.aud__phone` (home): the phone frame's own text colour is inherited by its white screen; the frame itself has no text. False positive.
- `.st__go:disabled` (wizard): disabled controls are exempt (WCAG 1.4.3).
- `group-page .gp__back`, `.gp__ctas .cp__share`, `.tpl-luxury .clk__cells span`: translucent backgrounds over a dark hero; the
  script assumes white underneath, so these need a browser check, not a fix.
- Real failures in other workers' files: dashboard counters white on coral 3.03 and campaign `.gs__pct.is-over` white on
  #7cb518 2.48 → request W4-R6 (`--on-color` gives 5.08 and 6.21).
- Branches step numbers (flagged by the 12-10 browser sweep) already use `--spark-ink` (5.86) on this branch.
