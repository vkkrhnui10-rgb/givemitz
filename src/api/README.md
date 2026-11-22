# API layer (future)

Nothing here talks to a server yet, on purpose.

- `src/domain` — shared types (CampaignDraft, Group, ActivityEvent…).
- `src/mocks` — sample data for previews and the simulation. Never presented as real.
- `src/features/simulation` — in-memory "החיו את הקמפיין" engine. Everything it emits has `simulated: true`.
- `src/api` — the place for real calls (auth, campaigns, reports, points) once a secured backend exists.
  Until then, any action that changes points, money or status is shown as a demo action in the UI.
