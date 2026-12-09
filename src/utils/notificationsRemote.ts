import type { SupabaseConfig } from './supabaseConfig';
import type { AppNotification } from './notifications';

export async function fetchNotifications(
  config: SupabaseConfig,
  auth: { id: string; token: string }
): Promise<AppNotification[]> {
  try {
    const res = await fetch(`${config.url}/rest/v1/notifications?select=*`, {
      headers: {
        apikey: config.key,
        Authorization: `Bearer ${auth.token}`
      }
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

export async function markNotificationsRead(
  config: SupabaseConfig,
  auth: { id: string; token: string },
  ids: string[],
  now: Date
): Promise<void> {
  if (ids.length === 0) return;
  try {
    await fetch(`${config.url}/rest/v1/notifications?id=in.(${ids.join(',')})`, {
      method: 'PATCH',
      headers: {
        apikey: config.key,
        Authorization: `Bearer ${auth.token}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal'
      },
      body: JSON.stringify({ read_at: now.toISOString() })
    });
  } catch {
    // ignore
  }
}
