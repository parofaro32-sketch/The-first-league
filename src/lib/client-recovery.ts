export const RECOVERY_STORAGE_KEY = "pd_recovery_v1";

export function saveRecoveryToken(token: unknown): void {
  if (typeof window === "undefined") return;
  if (typeof token === "string" && token.length > 20) {
    try {
      localStorage.setItem(RECOVERY_STORAGE_KEY, token);
    } catch {
      // ignore
    }
  }
}

export function readRecoveryToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(RECOVERY_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function clearRecoveryToken(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(RECOVERY_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export async function tryRestoreAuthFromLocalToken(): Promise<any | null> {
  const token = readRecoveryToken();
  if (!token) return null;
  try {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 12000);
    const r = await fetch("/api/auth/restore", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ recoveryToken: token }),
      cache: "no-store",
      signal: ac.signal,
    }).finally(() => clearTimeout(t));
    const data = await r.json().catch(() => null);
    if (data?.authenticated && data?.user) {
      if (data.recoveryToken) saveRecoveryToken(data.recoveryToken);
      return data;
    }
    if (r.ok && data && data.authenticated === false) {
      // Token invalid for this DB state.
      clearRecoveryToken();
    }
    return null;
  } catch {
    return null;
  }
}
