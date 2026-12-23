import type { Snapshot } from '../../domain/app'
import { useAsync, type Async } from '../../lib/useAsync'

const never = <T,>() => new Promise<T>(() => {})

/**
 * The owner dashboard's public numbers (approved points, deeds, recent activity) come from the published snapshot, which
 * the live adapter finds through the campaign's slug, known only after the owner read of the campaign. Asked at the same
 * time as that read (on every fresh load of the dashboard), the snapshot read found no slug, failed once and was never
 * asked again, so "נקודות מאושרות" stayed empty until the manager moved inside the app (e2e-stack journey 1).
 * Here it waits for the campaign, and asks again when the campaign's state changes (a draft has nothing public; after
 * launch it has).
 */
export function useOwnerSnapshot(read: (id: string) => Promise<Snapshot>, id: string, campaign: { state: string } | null | undefined): Async<Snapshot> {
  return useAsync(() => (campaign ? read(id) : never<Snapshot>()), [id, campaign?.state])
}
