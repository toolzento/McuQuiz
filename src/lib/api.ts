import { supabase } from './supabase.ts';
import { callDirectSupabase } from './directSupabaseApi.ts';

const GUEST_ID_KEY = 'cinequiz_guest_id';

export function getGuestId(): string {
  if (typeof window === 'undefined') return 'local_ssr';
  let id = window.localStorage.getItem(GUEST_ID_KEY);
  if (!id) {
    id = `g_${Math.random().toString(36).slice(2, 12)}`;
    window.localStorage.setItem(GUEST_ID_KEY, id);
  }
  return id;
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;

  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Guest-Id', getGuestId());
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let res: Response;
  try {
    res = await fetch(path, { ...options, headers });
  } catch {
    return callDirectSupabase<T>(path, options);
  }

  const contentType = res.headers.get('content-type') || '';
  const text = await res.text();

  // On static hosts like Vercel where Express /api/* is not deployed, Vercel returns 404 NOT_FOUND
  // (plain text or HTML). Automatically fall back to direct Supabase PostgreSQL RLS + RPCs!
  const looksLikeMissingApiHost =
    res.status === 404 &&
    (!contentType.includes('application/json') || text.includes('NOT_FOUND') || text.includes('page could not be found'));

  if (looksLikeMissingApiHost) {
    return callDirectSupabase<T>(path, options);
  }

  let json: unknown = {};
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      if (!res.ok) {
        return callDirectSupabase<T>(path, options);
      }
      json = { error: text };
    }
  }

  if (!res.ok) {
    const errMsg =
      typeof json === 'object' && json !== null && 'error' in json
        ? String((json as { error: unknown }).error)
        : `Request failed (${res.status})`;
    throw new Error(errMsg);
  }

  return json as T;
}
