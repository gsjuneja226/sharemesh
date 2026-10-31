/**
 * Compute Nodes API Service
 * =========================
 * Manages the discovery of active workers in the distributed network.
 */

import api from './axios'

/**
 * Fetches the list of all currently heartbeat-active compute nodes.
 * Used by the dashboard to visualize system health and capacity.
 */
export const getAvailableNodes = () =>
  api.get('/nodes/available').then((r) => r.data)

/**
 * Fetches pending worker laptop connection requests waiting for approval.
 */
export const getPendingJoinRequests = () =>
  api.get('/nodes/join-requests').then((r) => r.data)

/**
 * Approves a pending worker laptop.
 */
export const approveJoinRequest = (requestId) =>
  api.post(`/nodes/join-request/${requestId}/approve`).then((r) => r.data)

/**
 * Declines a pending worker laptop.
 */
export const rejectJoinRequest = (requestId) =>
  api.post(`/nodes/join-request/${requestId}/reject`).then((r) => r.data)
