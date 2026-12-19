import { acceptedSet } from '../config/live'
/** ws-mcp: did THIS build accept the live "טיוטות מ-Claude" inbox (VITE_GM_ACCEPTED contains mcp-drafts)? Build fact, never a user choice. */
export function mcpDraftsAcceptedFrom(env: Record<string, string | undefined> = import.meta.env as Record<string, string | undefined>): boolean {
  return acceptedSet(env).has('mcp-drafts')
}
