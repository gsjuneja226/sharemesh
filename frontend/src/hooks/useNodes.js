/**
 * Grid Membership Hooks
 * =====================
 * Synchronizes real-time active compute nodes across the campus network.
 * Provides live polling, background synchronization, derived metrics,
 * and safe defaults for the distributed cluster.
 */

import { useQuery } from '@tanstack/react-query'
import { getAvailableNodes } from '../api/nodes'

/**
 * Query key factory for node queries.
 * Keeps query keys consistent across components and invalidations.
 */
export const nodeKeys = {
  all: ['nodes'],
  available: () => ['nodes'],
}

/**
 * Fetches the current list of online and available compute nodes.
 *
 * Improvements:
 * - refetchIntervalInBackground: keeps telemetry live when running terminal jobs / tab unfocused.
 * - placeholderData: returns empty array initially to avoid undefined checks.
 * - retry backoff: prevents server hammering during network hiccups.
 * - options passthrough: allows overriding polling intervals, disabling when unauthenticated, etc.
 */
export function useAvailableNodes(options = {}) {
  return useQuery({
    queryKey: nodeKeys.available(),
    queryFn: getAvailableNodes,
    refetchInterval: 3000, // Real-time poll every 3 seconds for live node telemetry
    refetchIntervalInBackground: true, // Keep telemetry live even when tab is backgrounded
    staleTime: 1000,
    placeholderData: [], // Safe fallback to avoid undefined errors in consumers
    retry: 2,
    retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 10000),
    ...options,
  })
}

/**
 * Derived hook: extracts only the active node count.
 * Components using this will only re-render when the count changes,
 * not on every telemetry/CPU/RAM heartbeat tick.
 */
export function useOnlineNodesCount(options = {}) {
  return useAvailableNodes({
    select: (nodes) => (Array.isArray(nodes) ? nodes.length : 0),
    ...options,
  })
}

/**
 * Derived hook: pre-aggregates total cluster capacity (RAM and CPU cores).
 */
export function useGridClusterCapacity(options = {}) {
  return useAvailableNodes({
    select: (nodes) => {
      if (!Array.isArray(nodes)) {
        return { totalCores: 0, totalRamMb: 0, nodeCount: 0 }
      }
      return {
        totalCores: nodes.reduce((acc, n) => acc + (n.total_cpu || 1), 0),
        totalRamMb: nodes.reduce((acc, n) => acc + (n.total_ram_mb || 0), 0),
        nodeCount: nodes.length,
      }
    },
    ...options,
  })
}
