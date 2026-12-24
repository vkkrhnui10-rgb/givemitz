// Vitest config used only by the Stryker mutation runs in this folder (part 13: are the tests strong enough?).
// Stryker is not a project dependency. To run one module (about 4-20 minutes, 2 workers):
//   STRYKER_TESTS="tests/quiz-engine.test.ts,tests/quiz-scoring-guard.test.ts" \
//   npx -y -p @stryker-mutator/core@9 -p @stryker-mutator/vitest-runner@9 stryker run stryker/quiz.conf.json
// STRYKER_TESTS (comma-separated globs) names the suites that exercise the mutated module, so each mutant re-runs only
// those. The *-server configs use the command runner over backend/unified/tests (node --test) instead.
// "tsconfigFile" points at a missing file on purpose: TypeScript 7 has no JS API for Stryker's tsconfig rewrite.
// payments-server: the billing tests load the function in a node:vm context without `process`, so for that run add
// process:{env:{__STRYKER_ACTIVE_MUTANT__:process.env.__STRYKER_ACTIVE_MUTANT__}} to their runInNewContext context.
// The suites used per module (STRYKER_TESTS):
//   quiz: tests/quiz-engine.test.ts,tests/quiz-bank.test.ts,tests/quiz-studio.test.ts,tests/quiz-show.test.tsx,tests/quiz-practice.test.ts,tests/quiz-token-renew.test.ts,tests/quiz-scoring-guard.test.ts
//   ranking: tests/finale.test.tsx,tests/city.test.tsx,tests/screen-modes.test.tsx,tests/ranking-guard.test.ts
//   raffle-client: tests/raffle-plan.test.ts,tests/raffle-draws.test.tsx,tests/contract/client-server.contract.test.ts,tests/raffle-guard.test.ts
//   payments-client: tests/live-adapter.test.ts,tests/launch-routes.test.ts,tests/launch-pages.test.ts,tests/payments-guard.test.ts
//   scoring-client: tests/modules-core.test.ts,tests/levels.test.ts,tests/night-1.test.tsx,tests/ws-modules-wiring.test.ts,tests/campaign-settle.test.tsx,tests/my-action-now.test.tsx,tests/finale.test.tsx,tests/scoring-guard.test.ts
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const alias = [{ find: /^gm\//, replacement: fileURLToPath(new URL('../src/vendor/gm/', import.meta.url)) }]
const include = (process.env.STRYKER_TESTS ?? '').split(',').map((s) => s.trim()).filter(Boolean)
if (!include.length) throw new Error('STRYKER_TESTS is empty')

export default defineConfig({
  root: fileURLToPath(new URL('..', import.meta.url)),
  resolve: { alias },
  test: { environment: 'jsdom', include, restoreMocks: true, testTimeout: 20000, env: { TZ: 'Asia/Jerusalem', GM_EXPECT_TZ: 'Asia/Jerusalem' } },
})
