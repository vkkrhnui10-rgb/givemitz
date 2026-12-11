# p2-unity requests

Shared-file edits (small, additive):
- `src/pages/campaign/CampaignPage.tsx` line 532: hero button label for a joined participant ("דיווח על משימה").
- `src/pages/dashboard/dashboard.css` (bottom nav 7 columns; phone report cards) — not in the shared list, noted anyway.
- `src/components/ui/kit.tsx` Modal: initial focus (skips the close button; dialog itself on touch), `tabIndex=-1`.
- No edits to contracts / adapters / App router / campaign-api / campaign-workspace / vendor.

Release plan: none (no candidate, no server change).

Owner questions:
1. Polin is still the trial licence (HANDOFF §35): the demo now shows it everywhere; buy the web licence before launch.
2. The demo's teacher screen is empty until a roster is imported (by design: no fake students). Seed a sample class in the demo?
