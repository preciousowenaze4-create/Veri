import { OfflineRequestError, emitConnectivityHint } from './network';

export async function parseJsonResponse<T>(res: Response): Promise<T> {
  if (res.headers.get('X-Veribox-Offline') === '1') {
    emitConnectivityHint(false);
    throw new OfflineRequestError('Offline mode active');
  }
  const raw = await res.text();
  if (!raw || !raw.trim()) {
    if (!res.ok) {
      throw new Error(`Request failed (${res.status})`);
    }
    emitConnectivityHint(true);
    return {} as T;
  }
  try {
    const parsed = JSON.parse(raw) as T & { offline?: boolean };
    if (parsed && typeof parsed === 'object' && parsed.offline === true) {
      emitConnectivityHint(false);
      throw new OfflineRequestError('Offline mode active');
    }
    emitConnectivityHint(true);
    return parsed;
  } catch (err) {
    if (err instanceof OfflineRequestError) {
      throw err;
    }
    const trimmed = raw.trim();
    const looksHtml = trimmed.startsWith('<') || trimmed.toLowerCase().includes('<!doctype');
    throw new Error(
      looksHtml
        ? `Server returned an unexpected response (${res.status}). Please refresh and retry.`
        : trimmed.slice(0, 140) || `Invalid server response (${res.status})`
    );
  }
}
