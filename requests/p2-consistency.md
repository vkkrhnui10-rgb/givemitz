# p2-consistency requests

Shared-file edits (small):
- `src/pages/dashboard/DashboardPage.tsx`: the content wrapper is now `<main id="main">`; the inner `<main role="tabpanel">` is a `<div>` (restores the main landmark; no visual change).
- `src/styles/tokens.css`, `src/components/ui/kit.tsx` (BackLink, PageHead), `src/styles/system.css` (.ui-page, .ui-back): owned by this worker this round.
- Markup only: CampaignPage (named sections, ticker region), home Header (account links in a nav), RewardShop aria-labels ("עריכה: …"; tests/shop-owner.test.tsx updated to the new labels).
- No contracts / adapters / router / server / vendor edits. No release-plan line (no candidate).

For other workstreams:
- studio thread: `requests/p2-consistency-studio.md` (exact fix list; remove the studio allowlist entry when done).
- boxsound: the 4 requested tokens are in tokens.css (`--box-room`, `--box-night`, `--box-turq`, `--box-violet`); boxes.css can drop its fallbacks, then remove the boxes allowlist entry.

Owner questions:
1. City board and city TV moved from navy to the GiveMitz slate. OK, or keep navy as a city "theme"?
2. Control screen title is now "לוח בקרה". OK?
