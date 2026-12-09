import { createClient, type SupabaseClient, type User as SupabaseUser } from '@supabase/supabase-js';

const SB_PUBLIC_CFG_CACHE_KEY = 'veribox_sb_public_cfg_v1';
const CACHED_AUTH_USER_KEY = 'veribox_cached_auth_user_v1';

function normalizeSupabaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/^["']|["']$/g, '').trim();
  if (!trimmed) return '';
  try {
    return new URL(trimmed).origin;
  } catch {
    return trimmed.replace(/\/+(rest|auth|storage|functions)\/v\d+\/*$/i, '').replace(/\/+$/, '');
  }
}

const DEFAULT_OWNER_ADMIN_EMAILS = ['preciousddkid@gmail.com', 'ddkidrich@gmail.com'];
let cachedOwnerEmails: string[] = [...DEFAULT_OWNER_ADMIN_EMAILS];

function normalizeOwnerEmailList(raw: unknown): string[] {
  const incoming = Array.isArray(raw)
    ? raw
        .map((e) => (typeof e === 'string' ? e.trim().toLowerCase() : ''))
        .filter((e) => e.includes('@'))
    : [];
  return Array.from(new Set([...DEFAULT_OWNER_ADMIN_EMAILS, ...incoming]));
}

export function getOwnerAdminEmails(): string[] {
  return [...cachedOwnerEmails];
}

export function isOwnerAdminEmail(
  email: string | null | undefined,
  extraAllowlist?: readonly string[]
): boolean {
  const clean = (email || '').trim().toLowerCase();
  if (!clean) return false;
  if (cachedOwnerEmails.includes(clean)) return true;
  if (extraAllowlist && extraAllowlist.some((e) => e.trim().toLowerCase() === clean)) {
    return true;
  }
  return false;
}

function readCachedPublicConfig(): { url: string; anonKey: string; ownerEmails?: string[] } | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(SB_PUBLIC_CFG_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      url?: string;
      anonKey?: string;
      ownerEmails?: string[];
    };
    if (Array.isArray(parsed.ownerEmails)) {
      cachedOwnerEmails = normalizeOwnerEmailList(parsed.ownerEmails);
    }
    const url = normalizeSupabaseUrl(parsed.url || '');
    const anonKey = (parsed.anonKey || '').trim();
    if (url && anonKey.length > 5 && !anonKey.startsWith('MY_')) {
      return { url, anonKey, ownerEmails: cachedOwnerEmails };
    }
  } catch {
    // non-blocking
  }
  return null;
}

function writeCachedPublicConfig(url: string, anonKey: string, ownerEmails?: string[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const cleanUrl = normalizeSupabaseUrl(url);
    const cleanKey = anonKey.trim();
    if (!cleanUrl || cleanKey.length <= 5) return;
    const normalizedOwners = normalizeOwnerEmailList(ownerEmails);
    cachedOwnerEmails = normalizedOwners;
    window.localStorage.setItem(
      SB_PUBLIC_CFG_CACHE_KEY,
      JSON.stringify({ url: cleanUrl, anonKey: cleanKey, ownerEmails: normalizedOwners })
    );
  } catch {
    // non-blocking
  }
}

export function readCachedAuthUser(): SupabaseUser | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const direct = window.localStorage.getItem(CACHED_AUTH_USER_KEY);
    if (direct) {
      const parsed = JSON.parse(direct) as SupabaseUser | null;
      if (parsed && typeof parsed.id === 'string' && parsed.id) {
        return parsed;
      }
    }

    // Fallback: inspect Supabase's own persisted auth token entry (sb-*-auth-token)
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith('sb-') || !key.endsWith('-auth-token')) continue;
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as {
        user?: SupabaseUser;
        currentSession?: { user?: SupabaseUser };
      };
      const candidate = parsed?.user || parsed?.currentSession?.user;
      if (candidate && typeof candidate.id === 'string' && candidate.id) {
        return candidate;
      }
    }
  } catch {
    // non-blocking
  }
  return null;
}

export function writeCachedAuthUser(user: SupabaseUser | null): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (!user || !user.id) {
      window.localStorage.removeItem(CACHED_AUTH_USER_KEY);
      return;
    }
    const slimUser: SupabaseUser = {
      id: user.id,
      app_metadata: user.app_metadata || {},
      user_metadata: user.user_metadata || {},
      aud: user.aud || 'authenticated',
      created_at: user.created_at || new Date().toISOString(),
      email: user.email,
      phone: user.phone,
      role: user.role,
      updated_at: user.updated_at,
    };
    window.localStorage.setItem(CACHED_AUTH_USER_KEY, JSON.stringify(slimUser));
  } catch {
    // non-blocking
  }
}

const envUrl = normalizeSupabaseUrl(import.meta.env.VITE_SUPABASE_URL || '');
const envAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
const cachedCfg = readCachedPublicConfig();

function buildClient(url: string, anonKey: string): SupabaseClient {
  return createClient(normalizeSupabaseUrl(url), anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
    realtime: {
      heartbeatIntervalMs: 15000,
      timeout: 12000,
      params: {
        eventsPerSecond: 10,
      },
    },
  });
}

let activeClient: SupabaseClient | null =
  envUrl && envAnonKey.length > 5 && !envAnonKey.startsWith('MY_')
    ? buildClient(envUrl, envAnonKey)
    : cachedCfg
      ? buildClient(cachedCfg.url, cachedCfg.anonKey)
      : null;

export const supabase = activeClient;

let initPromise: Promise<SupabaseClient | null> | null = null;

export async function refreshSupabasePublicConfig(): Promise<string[]> {
  try {
    const res = await fetch('/api/auth/public-config', {
      cache: 'no-store',
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return getOwnerAdminEmails();
    const data = (await res.json()) as {
      configured?: boolean;
      url?: string | null;
      anonKey?: string | null;
      ownerEmails?: string[];
    };
    if (Array.isArray(data.ownerEmails)) {
      cachedOwnerEmails = normalizeOwnerEmailList(data.ownerEmails);
    }
    if (data.configured && data.url && data.anonKey) {
      writeCachedPublicConfig(data.url, data.anonKey, cachedOwnerEmails);
      if (!activeClient) {
        activeClient = buildClient(data.url, data.anonKey);
      }
    }
  } catch {
    // Non-blocking fallback
  }
  return getOwnerAdminEmails();
}

export async function ensureSupabaseClient(): Promise<SupabaseClient | null> {
  if (activeClient) return activeClient;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    await refreshSupabasePublicConfig();
    return activeClient;
  })();

  return initPromise;
}

export async function syncSupabaseRealtimeAuth(
  client: SupabaseClient | null
): Promise<string | null> {
  if (!client) return null;
  try {
    const { data } = await client.auth.getSession();
    const token = data.session?.access_token ?? null;
    if (token) {
      await client.realtime.setAuth(token);
    }
    return token;
  } catch {
    return null;
  }
}

export function getActiveSupabaseClient(): SupabaseClient | null {
  return activeClient;
}
