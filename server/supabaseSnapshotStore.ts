import type { DatabaseSnapshot } from './supabaseSnapshotTypes.ts';

function getConfig() {
  const url = String(process.env.SUPABASE_URL || '').trim().replace(/\/$/, '');
  const serviceKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return { url, serviceKey };
}

export function isSupabaseSnapshotConfigured(): boolean {
  const { url, serviceKey } = getConfig();
  return Boolean(url && serviceKey);
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  const { url, serviceKey } = getConfig();
  if (!url || !serviceKey) throw new Error('Supabase snapshot storage is not configured.');
  const response = await fetch(`${url}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 500);
    throw new Error(`Supabase snapshot request failed (${response.status}): ${detail}`);
  }
  return response;
}

export async function loadSupabaseSnapshot(): Promise<DatabaseSnapshot | null> {
  const response = await request('pamz_app_state?select=payload&id=eq.primary&limit=1');
  const rows = await response.json() as Array<{ payload?: DatabaseSnapshot }>;
  return rows[0]?.payload && typeof rows[0].payload === 'object' ? rows[0].payload : null;
}

export async function saveSupabaseSnapshot(snapshot: DatabaseSnapshot): Promise<void> {
  await request('pamz_app_state?on_conflict=id', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({
      id: 'primary',
      payload: snapshot,
      updated_at: new Date().toISOString(),
    }),
  });
}
