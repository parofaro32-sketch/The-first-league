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

const FA_SIGN_BACKUP_KEY = "pd_fa_sign_backups_v1";

export function getFaSignBackups(): any[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(FA_SIGN_BACKUP_KEY);
    const p = raw ? JSON.parse(raw) : [];
    return Array.isArray(p) ? p : [];
  } catch {
    return [];
  }
}

export function setFaSignBackups(list: any[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(FA_SIGN_BACKUP_KEY, JSON.stringify(list.slice(-50)));
  } catch {}
}

export async function reconcileFreeAgentBackups(): Promise<{ restored: number }> {
  if (typeof window === "undefined") return { restored: 0 };
  let backups = getFaSignBackups();
  if (backups.length === 0) return { restored: 0 };

  // Attempt backups that were actually accepted before (including ones restored earlier,
  // because a no-DB /tmp reset can wipe the DB again later).
  const pending = backups.filter((b: any) => b?.freeAgentId && (b?.accepted === true || b?.accepted === undefined) && !b?.restoreConflict);
  if (pending.length === 0) return { restored: 0 };

  try {
    // Fetch available free agents (best-effort) to remap IDs by name after DB reset.
    let agents: any[] = [];
    try {
      const res = await fetch("/api/free-agents?limit=200&sort=ovr_desc", { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (res?.ok && Array.isArray(json?.agents)) agents = json.agents;
    } catch {}
    const availableIds = new Set(agents.map((a: any) => a.id));
    const byName = new Map(agents.map((a: any) => [String(a.name || "").toLowerCase(), a.id]));

    // Also try to detect if player is already on our roster (already restored in this DB state).
    let rosterNames = new Set<string>();
    try {
      const dr = await fetch("/api/dashboard", { cache: "no-store" });
      const dj = await dr.json().catch(() => null);
      const players = Array.isArray(dj?.players) ? dj.players : [];
      rosterNames = new Set(players.map((p: any) => String(p.name || `${p.firstName || ""} ${p.lastName || ""}`).trim().toLowerCase()).filter(Boolean));
    } catch {}

    const toReconcile: any[] = [];
    for (const b of pending) {
      const nameKey = String(b.playerName || "").toLowerCase().trim();
      if (nameKey && rosterNames.has(nameKey)) {
        // Already on roster in current DB state - nothing to do now.
        continue;
      }
      if (availableIds.has(b.freeAgentId)) {
        toReconcile.push(b);
        continue;
      }
      const nameId = b.playerName ? byName.get(String(b.playerName).toLowerCase()) : null;
      if (nameId) {
        toReconcile.push({ ...b, freeAgentId: nameId });
      } else {
        // Agent not in available list; still attempt restore by original ID (server will idempotently succeed if already ours).
        toReconcile.push(b);
      }
    }

    let restored = 0;
    let authRetried = false;
    for (const b of toReconcile.slice(0, 5)) {
      try {
        const doSign = () => fetch("/api/free-agents/sign", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            freeAgentId: b.freeAgentId,
            weeklyWage: b.weeklyWage,
            signingBonus: b.signingBonus,
            guaranteedMatches: b.guaranteedMatches,
            contractLength: b.contractLength,
            squadRole: b.squadRole,
            restoreMode: true,
          }),
        });
        let rr = await doSign();
        if (rr.status === 401 && !authRetried) {
          authRetried = true;
          try { await tryRestoreAuthFromLocalToken(); } catch {}
          rr = await doSign();
        }
        const jj = await rr.json().catch(() => ({}));
        if (rr.ok && jj.accepted) {
          restored++;
          backups = getFaSignBackups().map((x: any) =>
            x?.freeAgentId === b.freeAgentId || (b.playerName && x?.playerName === b.playerName)
              ? { ...x, freeAgentId: b.freeAgentId, playerId: jj.player?.id ?? x.playerId ?? null, restoredConfirmed: true, restoredAt: Date.now() }
              : x
          );
          setFaSignBackups(backups);
        } else if (rr.status === 409) {
          // Real conflict (signed by someone else). Keep a record but stop retrying this one.
          backups = getFaSignBackups().map((x: any) =>
            x?.freeAgentId === b.freeAgentId ? { ...x, restoreConflict: true, restoredAt: Date.now() } : x
          );
          setFaSignBackups(backups);
        } else if (rr.status === 401) {
          // Auth still not ready; stop and retry later.
          break;
        }
        // 400/404/500: keep backup for next retry.
      } catch {
        // network/transient - keep for next retry
      }
    }
    return { restored };
  } catch {
    return { restored: 0 };
  }
}

const LINEUP_BACKUP_KEY = "pd_lineup_backup_v1";

export type LineupBackupPayload = {
  clubId: string;
  formation: string;
  tactics?: any;
  starters: Array<{ slotIndex: number; playerId: string; customX: number | null; customY: number | null }>;
  bench: Array<{ slotIndex: number; playerId: string }>;
  savedAt: number;
  v: 1;
};

export function readLineupBackup(): LineupBackupPayload | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(LINEUP_BACKUP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.v !== 1 || typeof parsed.clubId !== "string") return null;
    if (!Array.isArray(parsed.starters) || !Array.isArray(parsed.bench) || typeof parsed.formation !== "string") return null;
    return parsed as LineupBackupPayload;
  } catch {
    return null;
  }
}

export function writeLineupBackup(payload: LineupBackupPayload): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(LINEUP_BACKUP_KEY, JSON.stringify(payload));
  } catch {}
}

function lineupSig(formation: string, starters: Array<any>, bench: Array<any>) {
  const s = [...starters].sort((a,b)=>Number(a.slotIndex)-Number(b.slotIndex)).map(x=>`${x.slotIndex}:${x.playerId}:${x.customX ?? ""}:${x.customY ?? ""}`).join("|");
  const b = [...bench].sort((a,b)=>Number(a.slotIndex)-Number(b.slotIndex)).map(x=>`${x.slotIndex}:${x.playerId}`).join("|");
  return `${formation}::${s}::${b}`;
}

export async function reconcileLineupBackup(expectedClubId?: string | null): Promise<{ restored: boolean }> {
  if (typeof window === "undefined") return { restored: false };
  const backup = readLineupBackup();
  if (!backup) return { restored: false };
  if (expectedClubId && backup.clubId !== expectedClubId) return { restored: false };

  try {
    const res = await fetch("/api/lineup", { cache: "no-store" });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.club?.id || !Array.isArray(json?.players)) return { restored: false };
    if (backup.clubId !== json.club.id) return { restored: false };

    const allIds = new Set((json.players as any[]).map((p: any) => p.id));
    const starterOk = backup.starters.length === 11 && backup.starters.every((s) => allIds.has(s.playerId));
    const benchIds = backup.bench.map((b) => b.playerId).filter((id) => allIds.has(id));
    const all = new Set([...backup.starters.map((s) => s.playerId), ...benchIds]);
    const samePlayerSet = starterOk && all.size === allIds.size && [...allIds].every((id) => all.has(id));
    if (!samePlayerSet) return { restored: false };

    const serverSlots = Array.isArray(json?.lineup?.slots) ? json.lineup.slots : [];
    const serverStarters = serverSlots.filter((s: any) => s.slotType === "STARTER").map((s: any) => ({ slotIndex: s.slotIndex, playerId: s.playerId, customX: s.customX ?? null, customY: s.customY ?? null }));
    const serverBench = serverSlots.filter((s: any) => s.slotType === "BENCH").map((s: any) => ({ slotIndex: s.slotIndex, playerId: s.playerId }));

    const serverSig = lineupSig(json?.lineup?.formation || "4-3-3", serverStarters, serverBench);
    const backupSig = lineupSig(backup.formation, backup.starters, backup.bench);
    const serverTactics = JSON.stringify(json?.lineup?.tactics || {});
    const backupTactics = JSON.stringify(backup.tactics || {});
    const tacticsDifferent = backup.tactics && serverTactics !== backupTactics;
    if (serverSig === backupSig && !tacticsDifferent) return { restored: false };

    const rr = await fetch("/api/lineup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        formation: backup.formation,
        tactics: backup.tactics || undefined,
        starters: backup.starters.map((s) => ({ slotIndex: s.slotIndex, playerId: s.playerId, customX: s.customX ?? null, customY: s.customY ?? null })),
        bench: backup.bench.map((b, idx) => ({ slotIndex: idx, playerId: b.playerId })),
      }),
    });
    return { restored: rr.ok };
  } catch {
    return { restored: false };
  }
}


const STATE_VAULT_KEY = "pd_state_vault_v1";
const STATE_VAULT_DB = "pd_state_vault_db";
const STATE_VAULT_STORE = "kv";

function idbSet(key: string, value: any) {
  if (typeof window === "undefined" || !(window as any).indexedDB) return;
  try {
    const req = (window as any).indexedDB.open(STATE_VAULT_DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STATE_VAULT_STORE)) db.createObjectStore(STATE_VAULT_STORE);
    };
    req.onsuccess = () => {
      try {
        const db = req.result;
        const tx = db.transaction(STATE_VAULT_STORE, "readwrite");
        tx.objectStore(STATE_VAULT_STORE).put(value, key);
        tx.oncomplete = () => db.close();
        tx.onerror = () => db.close();
      } catch {}
    };
  } catch {}
}

function idbGet(key: string): Promise<any | null> {
  return new Promise((resolve) => {
    if (typeof window === "undefined" || !(window as any).indexedDB) return resolve(null);
    try {
      const req = (window as any).indexedDB.open(STATE_VAULT_DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STATE_VAULT_STORE)) db.createObjectStore(STATE_VAULT_STORE);
      };
      req.onsuccess = () => {
        try {
          const db = req.result;
          const tx = db.transaction(STATE_VAULT_STORE, "readonly");
          const getReq = tx.objectStore(STATE_VAULT_STORE).get(key);
          getReq.onsuccess = () => { try { db.close(); } catch {} resolve(getReq.result ?? null); };
          getReq.onerror = () => { try { db.close(); } catch {} resolve(null); };
        } catch { resolve(null); }
      };
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}

export function saveStateVault(snapshot: any) {
  if (typeof window === "undefined" || !snapshot) return;
  const payload = { savedAt: Date.now(), snapshot };
  try { localStorage.setItem(STATE_VAULT_KEY, JSON.stringify(payload)); } catch {}
  idbSet(STATE_VAULT_KEY, payload);
}

export function loadStateVault(): any | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STATE_VAULT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.snapshot) return parsed.snapshot;
    }
  } catch {}
  return null;
}

export async function loadStateVaultAsync(): Promise<any | null> {
  const local = loadStateVault();
  if (local) return local;
  try {
    const payload = await idbGet(STATE_VAULT_KEY);
    if (payload?.snapshot) {
      // Rehydrate localStorage from IndexedDB.
      try { localStorage.setItem(STATE_VAULT_KEY, JSON.stringify(payload)); } catch {}
      return payload.snapshot;
    }
  } catch {}
  return null;
}

export async function fetchAndStoreStateBackup(): Promise<any | null> {
  if (typeof window === "undefined") return null;
  try {
    const res = await fetch("/api/state/backup", { cache: "no-store" });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.ok || !json?.snapshot) return null;
    saveStateVault(json.snapshot);

    // Also refresh discrete backups for stronger recovery.
    try {
      const snap = json.snapshot;
      if (snap?.club?.id && snap?.lineup) {
        const lb = {
          clubId: snap.club.id,
          formation: snap.lineup.formation,
          tactics: snap.lineup.tactics || {},
          starters: Array.isArray(snap.lineup.starters) ? snap.lineup.starters : [],
          bench: Array.isArray(snap.lineup.bench) ? snap.lineup.bench : [],
          savedAt: Date.now(),
          v: 1,
        };
        localStorage.setItem(LINEUP_BACKUP_KEY, JSON.stringify(lb));
      }
      if (snap?.club?.id && snap?.club?.activeKitType) {
        localStorage.setItem(`pd.v1.kits.active.${snap.club.id}`, String(snap.club.activeKitType));
      }
      if (Array.isArray(snap?.freeAgentSignings) && snap.freeAgentSignings.length > 0) {
        const existing = getFaSignBackups();
        const byId = new Map(existing.map((x: any) => [x?.freeAgentId, x]));
        for (const fa of snap.freeAgentSignings) {
          if (!fa?.freeAgentId) continue;
          const prev = byId.get(fa.freeAgentId) || {};
          byId.set(fa.freeAgentId, { ...prev, ...fa, accepted: true });
        }
        setFaSignBackups(Array.from(byId.values()));
      }
    } catch {}
    return json.snapshot;
  } catch {
    return null;
  }
}

export async function restoreStateVaultToServer(): Promise<{ ok: boolean; restored?: any }> {
  if (typeof window === "undefined") return { ok: false };
  const snapshot = await loadStateVaultAsync();
  if (!snapshot) return { ok: false };

  let restored: any = null;
  try {
    const res = await fetch("/api/state/restore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ snapshot }),
    });
    const json = await res.json().catch(() => null);
    if (res.ok && json?.ok) restored = json.restored || null;
  } catch {}

  // Always attempt free-agent replay too (idempotent).
  try { await reconcileFreeAgentBackups(); } catch {}

  return { ok: !!restored, restored };
}
