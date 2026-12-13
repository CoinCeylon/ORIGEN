import { api } from './api';

/** One query definition for alert lists, shared by the alerts page and the sidebar count so they share a cache entry. */
export const alertsQuery = (reviewed: boolean, enabled = true) => ({
  queryKey: ['alerts', reviewed ? 'reviewed' : 'open'] as const,
  queryFn: () => api.alerts(reviewed),
  refetchInterval: 5000,
  enabled,
});
