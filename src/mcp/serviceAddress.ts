import { shareServiceAddress } from '../io/shareRequest.ts'

/**
 * The public address AI clients connect to: its own where the build names one, otherwise the share service's.
 * Kept out of shareRequest.ts, which every visit loads at startup.
 */
export const mcpServiceAddress = (): string =>
  ((import.meta.env.VITE_MCP_ORIGIN as string | undefined) ?? '').trim().replace(/\/+$/, '') || shareServiceAddress()
