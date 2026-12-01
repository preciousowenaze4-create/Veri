export const CONNECTIVITY_EVENT = 'veribox:connectivity';

export class OfflineRequestError extends Error {
  code = 'OFFLINE';

  constructor(message = 'You are currently offline.') {
    super(message);
    this.name = 'OfflineRequestError';
  }
}

export function isDeviceOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export function emitConnectivityHint(online: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent<{ online: boolean }>(CONNECTIVITY_EVENT, {
        detail: { online },
      })
    );
  } catch {
    // Non-blocking
  }
}

export function isOfflineNetworkError(err: unknown): boolean {
  if (isDeviceOffline()) return true;
  if (!err) return false;
  if (err instanceof OfflineRequestError) return true;

  if (typeof err === 'object') {
    const record = err as { code?: unknown; name?: unknown; message?: unknown; offline?: unknown };
    if (record.offline === true || record.code === 'OFFLINE') return true;
    const name = typeof record.name === 'string' ? record.name : '';
    if (name === 'AbortError' || name === 'TimeoutError' || name === 'OfflineRequestError') {
      return true;
    }
    const msg = typeof record.message === 'string' ? record.message : '';
    if (
      /failed to fetch|load failed|networkerror|network request failed|internet disconnected|err_internet_disconnected|internet connection appears to be offline|network is offline|the operation was aborted|timeout/i.test(
        msg
      )
    ) {
      return true;
    }
  }

  if (typeof err === 'string') {
    return /failed to fetch|load failed|networkerror|network request failed|internet disconnected|offline/i.test(
      err
    );
  }

  return false;
}
