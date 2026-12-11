# P2 infra · package 3: error handling and network recovery — evidence

Audit (code read of every live adapter call path and every screen that saves): what was found and fixed.

| Finding | Fix | Test |
|---|---|---|
| Idempotent reads had no retry: one dropped packet or a 503 on a read showed "אין חיבור" | `src/api/live/retry.ts` `withReadRetry`: every `run('read')` in the live adapter retries a NetworkError (network or 5xx) twice (400 ms, 1200 ms), never a 4xx, never a write, not while offline | infra-network-recovery: retry unit + live adapter 503,503,200 → 3 calls; 403 → 1 call |
| Owner note "שחזור מצב מתגים כאשר פעולת שמירה נכשלת": the Features switch flipped optimistically and stayed flipped after a failed save | `Features.tsx` restores the switch's previous state, shows the error, re-reads the server list (an uncertain write may have landed) | switch stays ON after a failed OFF; list re-read; Hebrew error shown. Fails on the old code (checked) |
| Settings → publish and the "campaign ready" screen: `slugAvailable(...).then(set)` had no rejection handler → unhandled rejection and "בודקים…" forever (save disabled) | failed check is a state: "לא הצלחנו לבדוק אם הכתובת פנויה…" | Settings publish test |
| "Campaign ready" slug save: `await update` without try → unhandled rejection, button stuck on "שומר…" | try/catch/finally + Hebrew toast | (code path; covered by tsc and review) |
| No error boundary: a lazy route chunk that fails (offline, or a new deploy replaced the files) or a render crash = blank white page | `src/components/app/RouteBoundary.tsx` around the routes (keyed by route): chunk error → "צריך לטעון את הדף מחדש" / offline text, reloads by itself on `online`; other errors → "משהו השתבש במסך הזה" + reload + home | route boundary tests (both cases, online event) |
| Other switches checked: daily challenge, reward shop, proof policy, task active, settings toggles | already non-optimistic (state set from the server answer) or a local draft saved by an explicit button; no change | — |
| Offline banners | already on the campaign page and dashboard (`NetPill`); participant reports queue offline (existing outbox) | existing tests |

vitest (verbose):
```
✓ tests/infra-network-recovery.test.tsx > read retry > retries a NetworkError twice with back-off, then gives up; never retries a refusal or an uncertain write 8ms
✓ tests/infra-network-recovery.test.tsx > read retry > live adapter: a list that hits 503 twice succeeds on the third try; a 4xx is not retried 15ms
✓ tests/infra-network-recovery.test.tsx > route boundary > a chunk that cannot load: Hebrew reload screen; reloads by itself when the network returns 114ms
✓ tests/infra-network-recovery.test.tsx > route boundary > any other crash: "משהו השתבש" with reload and home, not a blank page; the online event does not reload it 86ms
✓ tests/infra-network-recovery.test.tsx > switches roll back when the save fails > Features: the module switch returns to its previous position after a failed save, and the server state is re-read 9
✓ tests/infra-network-recovery.test.tsx > slug check that fails is said, not "checking…" forever > Settings → publish: a failed availability check shows a Hebrew hint and keeps saving disabled 8
```
Whole suite after the changes: `Test Files 46 passed (46) · Tests 449 passed (449)`.
