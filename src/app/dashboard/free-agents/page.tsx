"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { parseMoneyInput, formatMoney } from "@/lib/money";

type Agent = {
  id: string;
  name: string;
  age: number;
  nationality: string;
  mainPosition: string;
  secondaryPosition: string;
  status: string;
  scouted: boolean;
  scoutingJobId: string | null;
  ovr: number | null;
  potential: number | null;
  playstyles?: string[];
};

function money(n: number) { return formatMoney(n); }
function parsedPreview(v: string): string | null { const n = parseMoneyInput(v); return n === null ? null : formatMoney(n); }
function playstyleLabel(id: string): string { return id.split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' '); }

const FA_SIGN_BACKUP_KEY = "pd_fa_sign_backups_v1";
function loadFaSignBackups(): any[] {
  if (typeof window === "undefined") return [];
  try { const raw = localStorage.getItem(FA_SIGN_BACKUP_KEY); const p = raw ? JSON.parse(raw) : []; return Array.isArray(p) ? p : []; } catch { return []; }
}
function saveFaSignBackup(entry: any) {
  if (typeof window === "undefined") return;
  try {
    const list = loadFaSignBackups().filter((x: any) => x?.freeAgentId !== entry?.freeAgentId);
    list.push({ ...entry, savedAt: Date.now(), v: 1 });
    localStorage.setItem(FA_SIGN_BACKUP_KEY, JSON.stringify(list.slice(-50)));
  } catch {}
}
function clearFaSignBackup(freeAgentId: string) {
  if (typeof window === "undefined") return;
  try {
    const list = loadFaSignBackups().filter((x: any) => x?.freeAgentId !== freeAgentId);
    localStorage.setItem(FA_SIGN_BACKUP_KEY, JSON.stringify(list));
  } catch {}
}

export default function FreeAgentsPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [myClub, setMyClub] = useState<{ id: string; name: string; budget: number } | null>(null);
  const [serverName, setServerName] = useState("");
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const autoOpenDoneRef = useRef(false);
  const [busy, setBusy] = useState<string | null>(null);

  // filters
  const [q, setQ] = useState("");
  const [pos, setPos] = useState("");
  const [minAge, setMinAge] = useState("");
  const [maxAge, setMaxAge] = useState("");
  const [sort, setSort] = useState("age_asc");
  const [ovrFilter, setOvrFilter] = useState("");

  // contract modal
  const [target, setTarget] = useState<Agent | null>(null);
  const [weeklyWage, setWeeklyWage] = useState("20000");
  const [signingBonus, setSigningBonus] = useState("100000");
  const [guaranteedMatches, setGuaranteedMatches] = useState("15");
  const [contractLength, setContractLength] = useState("2");
  const [squadRole, setSquadRole] = useState("rotation");

  const load = useCallback(async () => {
    setError(null);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (pos) params.set("position", pos);
      if (minAge) params.set("minAge", minAge);
      if (maxAge) params.set("maxAge", maxAge);
      if (sort) params.set("sort", sort);
      const res = await fetch(`/api/free-agents?${params.toString()}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (json.error === "NO_CLUB") { router.push("/servers"); return; }
        throw new Error(json.error || "Failed to load free agents.");
      }
      let nextAgents = (json.agents || []) as Agent[];
      setAgents(nextAgents);
      setMyClub(json.myClub || null);
      setServerName(json.server?.name || "");

      // No-DB fallback: if a locally-backed signed free agent is back in the available
      // pool after a /tmp DB reset, re-apply the same accepted signing automatically.
      try {
        const backups = loadFaSignBackups().filter((b: any) => b?.freeAgentId && (b.accepted === true || b.accepted === undefined) && !b.restoreConflict);
        const availableIds = new Set(nextAgents.map((a: Agent) => a.id));
        const byName = new Map(nextAgents.map((a: Agent) => [String((a as any).name || "").toLowerCase(), a.id]));
        const toReconcile: any[] = [];
        for (const b of backups) {
          if (availableIds.has(b.freeAgentId)) { toReconcile.push(b); continue; }
          const nameId = b.playerName ? byName.get(String(b.playerName).toLowerCase()) : null;
          toReconcile.push(nameId ? { ...b, freeAgentId: nameId } : b);
        }
        if (toReconcile.length > 0) {
          let changed = false;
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
                try {
                  const { tryRestoreAuthFromLocalToken } = await import("@/lib/client-recovery");
                  await tryRestoreAuthFromLocalToken();
                } catch {}
                rr = await doSign();
              }
              const jj = await rr.json().catch(() => ({}));
              if (rr.ok && jj.accepted) {
                changed = true;
                saveFaSignBackup({ ...b, freeAgentId: b.freeAgentId, playerId: jj.player?.id ?? b.playerId ?? null, accepted: true, restoredConfirmed: true, restoredAt: Date.now() });
              } else if (rr.status === 409) {
                // Real conflict (signed by another club) - mark conflict but keep record.
                saveFaSignBackup({ ...b, restoreConflict: true, restoredAt: Date.now() });
              } else if (rr.status === 401) {
                break;
              }
              // 400/404/500: keep backup for next retry.
            } catch {}
          }
          if (changed) {
            const res2 = await fetch(`/api/free-agents?${params.toString()}`, { cache: "no-store" });
            const j2 = await res2.json().catch(() => ({}));
            if (res2.ok && Array.isArray(j2.agents)) {
              nextAgents = j2.agents;
              setAgents(j2.agents);
            }
            if (res2.ok && j2.myClub) setMyClub(j2.myClub);
            setNotice({ type: "ok", text: "Recovered your signed free agent after a temporary server reset." });
          }
        }
      } catch {}
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load free agents.");
    } finally {
      setLoading(false);
    }
  }, [q, pos, minAge, maxAge, sort, router]);

  useEffect(() => { void load(); }, [load]);

  const filtered = useMemo(() => {
    let items = [...agents];
    if (ovrFilter === "scouted") items = items.filter((a) => a.scouted);
    if (ovrFilter === "unscouted") items = items.filter((a) => !a.scouted);
    if (ovrFilter === "70plus") items = items.filter((a) => (a.ovr ?? -1) >= 70);
    if (ovrFilter === "75plus") items = items.filter((a) => (a.ovr ?? -1) >= 75);
    if (ovrFilter === "80plus") items = items.filter((a) => (a.ovr ?? -1) >= 80);
    return items;
  }, [agents, ovrFilter]);

  async function scout(agent: Agent) {
    setBusy("scout:" + agent.id);
    setNotice(null);
    try {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), 30000);
      const res = await fetch("/api/free-agents/scout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ freeAgentId: agent.id }),
        signal: ac.signal,
      }).finally(() => clearTimeout(t));
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to request scouting.");
      if (json.alreadyScouted) {
        setNotice({ type: "ok", text: `${agent.name} has already been scouted. Open Scouting to view the report.` });
      } else if (json.alreadyPending) {
        setNotice({ type: "ok", text: `Scouting for ${agent.name} is already in progress. You'll be notified when the report is ready.` });
      } else {
        setNotice({ type: "ok", text: `Scouting request sent for ${agent.name}. Report arrives in about 1-2 hours.` });
      }
    } catch (e: any) {
      const msg = e?.name === "AbortError" ? "Scouting request timed out. Please try again." : (e.message || "Failed to request scouting.");
      setNotice({ type: "err", text: msg });
    } finally { setBusy(null); }
  }

  async function submitSign() {
    if (!target) return;
    const wageVal = parseMoneyInput(weeklyWage);
    const bonusVal = parseMoneyInput(signingBonus);
    if (wageVal === null || wageVal <= 0) { setNotice({ type: "err", text: "Enter a valid weekly wage (e.g. 20k, 50000)." }); return; }
    if (bonusVal === null || bonusVal < 0) { setNotice({ type: "err", text: "Enter a valid signing bonus (e.g. 100k, 0)." }); return; }
    setBusy("sign");
    setNotice(null);
    try {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), 45000);
      const res = await fetch("/api/free-agents/sign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          freeAgentId: target.id,
          weeklyWage: wageVal,
          signingBonus: bonusVal,
          guaranteedMatches: Number(guaranteedMatches),
          contractLength: Number(contractLength),
          squadRole,
        }),
        signal: ac.signal,
      }).finally(() => clearTimeout(t));
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to submit contract offer.");
      if (json.accepted) {
        saveFaSignBackup({
          freeAgentId: target.id,
          playerName: target.name,
          mainPosition: (target as any).mainPosition ?? null,
          ovr: (target as any).ovr ?? null,
          weeklyWage: wageVal,
          signingBonus: bonusVal,
          guaranteedMatches: Number(guaranteedMatches),
          contractLength: Number(contractLength),
          squadRole,
          playerId: json.player?.id ?? null,
          accepted: true,
          acceptedAt: Date.now(),
        });
        setNotice({ type: "ok", text: `${target.name} accepted the contract and joined your club. ${json.evaluation?.summary || ""}` });
        void import("@/lib/client-recovery").then((m) => m.fetchAndStoreStateBackup()).catch(() => {});
        setTarget(null);
        await load();
      } else if (json.decision === "COUNTER") {
        const c = json.evaluation?.counterOffer;
        if (c) {
          setWeeklyWage(String(c.weeklyWage));
          setSigningBonus(String(c.signingBonus));
          setGuaranteedMatches(String(c.guaranteedMatches));
          setContractLength(String(c.contractLength));
          setSquadRole(c.squadRole);
        }
        setNotice({ type: "err", text: `${target.name} wants improved terms. ${json.evaluation?.summary || ""}` });
        // keep modal open
      } else {
        setNotice({ type: "err", text: `${target.name} rejected the offer. ${json.evaluation?.summary || (json.evaluation?.reasons || []).join(" ")}` });
      }
    } catch (e: any) {
      const msg = e?.name === "AbortError" ? "Contract offer timed out. Please try again." : (e.message || "Failed to submit contract offer.");
      setNotice({ type: "err", text: msg });
    } finally { setBusy(null); }
  }

  return (
    <AppShell active="free-agents">
      <div className="mx-auto max-w-[1680px] px-5 py-6 md:px-8">
        <div className="page-hero">
          <div className="page-hero-inner">
            <div>
              <p className="page-kicker">Recruitment</p>
              <h1 className="page-title mt-4 text-4xl sm:text-5xl md:text-6xl">Free Agents</h1>
              <p className="page-sub mt-4 max-w-2xl">
                {serverName ? `${serverName} free-agent pool. ` : ""}Scout players to reveal detailed attributes and OVR, then negotiate a contract. Only public information is shown before scouting.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="stat-block"><p className="stat-label">Available</p><p className="stat-value stat-value-gold mt-2">{agents.length}</p></div>
              <div className="stat-block"><p className="stat-label">Budget</p><p className="stat-value mt-2 text-2xl sm:text-[2rem]">{myClub ? money(myClub.budget) : "—"}</p></div>
              <div className="stat-block"><p className="stat-label">Scouted</p><p className="stat-value mt-2">{agents.filter((a) => a.scouted).length}</p></div>
            </div>
          </div>
        </div>

        {notice && (
          <div className={`mt-5 rounded-lg border px-4 py-3 text-sm ${notice.type === "ok" ? "border-[#7ee6c3]/25 bg-[#7ee6c3]/[0.06] text-[#d7f5ea]" : "border-[#ff6f6a]/25 bg-[#ff6f6a]/[0.06] text-[#ffbfba]"}`}>
            {notice.text}
          </div>
        )}
        {error && <div className="mt-5 rounded-lg border border-[#ff6f6a]/25 bg-[#ff6f6a]/[0.06] px-4 py-3 text-sm text-[#ffbfba]">{error}</div>}

        <div className="mt-6 panel rounded-2xl p-4">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-6">
            <input className="input-field xl:col-span-2" placeholder="Search player name..." value={q} onChange={(e) => setQ(e.target.value)} />
            <select className="input-field" value={pos} onChange={(e) => setPos(e.target.value)}>
              <option value="">All positions</option>
              {["GK","LB","CB","RB","CDM","CM","CAM","LW","RW","ST"].map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <select className="input-field" value={ovrFilter} onChange={(e) => setOvrFilter(e.target.value)}>
              <option value="">Any scouting status</option>
              <option value="scouted">Scouted only</option>
              <option value="unscouted">Not scouted</option>
              <option value="70plus">Discovered OVR 70+</option>
              <option value="75plus">Discovered OVR 75+</option>
              <option value="80plus">Discovered OVR 80+</option>
            </select>
            <select className="input-field" value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="age_asc">Age (youngest)</option>
              <option value="age_desc">Age (oldest)</option>
              <option value="name_asc">Name A-Z</option>
              <option value="ovr_desc">Discovered OVR</option>
            </select>
            <div className="flex gap-2">
              <input className="input-field" placeholder="Min age" value={minAge} onChange={(e) => setMinAge(e.target.value)} />
              <input className="input-field" placeholder="Max age" value={maxAge} onChange={(e) => setMaxAge(e.target.value)} />
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between gap-3">
            <p className="text-xs text-[#8d99a6]">OVR is shown only after a scouting report is completed.</p>
            <button className="btn-secondary px-4 py-2 text-[12px]" onClick={() => void load()}>Refresh</button>
          </div>
        </div>

        {loading ? (
          <div className="mt-10 panel rounded-2xl p-10 text-center">
            <div className="spinner mx-auto" />
            <p className="font-display mt-5 text-[12px] tracking-[0.24em] text-[#8d99a6] uppercase">Loading free agents</p>
          </div>
        ) : (
          <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {filtered.map((a) => {
              const ovrTone = !a.scouted ? "bg-[linear-gradient(180deg,#8a939c,#666f78)] text-[#121416]" : (a.ovr || 0) >= 82 ? "bg-[linear-gradient(180deg,#7ee6c3,#49c79b)] text-[#121820]" : (a.ovr || 0) >= 76 ? "bg-[linear-gradient(180deg,#f8d983,#efbe57)] text-[#121820]" : "bg-[linear-gradient(180deg,#d7e2eb,#aebccc)] text-[#121820]";
              return (
              <div key={a.id} className="player-card relative overflow-hidden">
                <div className="absolute top-0 left-0 right-0 h-[3px]" style={{ background: a.scouted ? "linear-gradient(90deg, #f5c86a, #7ee6c3)" : "linear-gradient(90deg, rgba(255,255,255,0.12), rgba(255,255,255,0.04))" }} />
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`flex h-14 w-14 items-center justify-center rounded-xl font-display text-[1.7rem] font-700 shadow-[0_8px_18px_rgba(0,0,0,0.22)] shrink-0 ${ovrTone}`}>
                      {a.scouted ? a.ovr : "?"}
                    </div>
                    <div className="min-w-0">
                      <p className="font-display text-xl font-700 uppercase tracking-[0.01em] text-[#f3f6f8] truncate">{a.name}</p>
                      <p className="mt-1 text-[12px] text-[#95a3af]">{a.nationality}</p>
                    </div>
                  </div>
                  <span className={`chip ${a.scouted ? "chip-green" : "chip-muted"}`}>
                    {a.scouted ? "Scouted" : "Hidden"}
                  </span>
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  <span className="pos-pill">{a.mainPosition}</span>
                  <span className="pos-pill">{a.secondaryPosition}</span>
                  <span className="pos-pill">Age {a.age}</span>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2">
                  <div className="rounded-xl border border-white/8 bg-black/20 p-3">
                    <p className="stat-label">OVR</p>
                    <p className="mt-1 font-display text-2xl font-700 text-[#f3f6f8]">{a.scouted ? a.ovr : <span className="text-[#6f7c8a]">Locked</span>}</p>
                  </div>
                  <div className="rounded-xl border border-white/8 bg-black/20 p-3">
                    <p className="stat-label">Potential</p>
                    <p className="mt-1 font-display text-2xl font-700 text-[#f3f6f8]">{a.scouted ? a.potential : <span className="text-[#6f7c8a]">Hidden</span>}</p>
                  </div>
                </div>

                <p className="mt-4 text-[12px] leading-6 text-[#8d99a6] min-h-[40px]">
                  {a.scouted ? "Report unlocked. Review the player and make your move." : "Attributes locked. Scout this player to reveal OVR, potential and profile."}
                </p>
                {a.scouted && (a.playstyles || []).length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {(a.playstyles || []).slice(0, 3).map((ps) => (
                      <span key={ps} className="rounded border border-[#f5c86a]/20 bg-[#f5c86a]/[0.06] px-2 py-1 text-[10px] text-[#f0e2b8]">{playstyleLabel(ps)}</span>
                    ))}
                  </div>
                )}

                <div className="mt-5 flex flex-wrap gap-2">
                  <button className="btn-secondary px-3 py-2 text-[11px]" disabled={busy === "scout:" + a.id} onClick={() => scout(a)}>
                    {busy === "scout:" + a.id ? "Requesting..." : a.scouted ? "Scout again" : "Scout"}
                  </button>
                  {a.scouted && a.scoutingJobId && (
                    <button className="btn-secondary px-3 py-2 text-[11px]" onClick={() => router.push(`/dashboard/scouting?report=${a.scoutingJobId}`)}>Report</button>
                  )}
                  <button className="btn-primary px-3 py-2 text-[11px] ml-auto" onClick={() => { setTarget(a); setNotice(null); }}>
                    Sign player
                  </button>
                </div>
              </div>
            );})}
          </div>
        )}

        {!loading && filtered.length === 0 && (
          <div className="mt-6 panel rounded-2xl p-8 text-center text-[#98a6b3]">No free agents match these filters.</div>
        )}
      </div>

      {target && (
        <div className="modal-backdrop" onClick={() => !busy && setTarget(null)}>
          <div className="panel w-full max-w-2xl rounded-xl p-6 md:p-7" onClick={(e) => e.stopPropagation()}>
            <p className="font-display text-[11px] tracking-[0.26em] text-[#f5c86a] uppercase">Contract offer</p>
            <h2 className="font-display mt-3 text-4xl font-700 uppercase text-[#f3f6f8]">{target.name}</h2>
            <p className="mt-2 text-sm text-[#98a6b3]">{target.mainPosition} / {target.secondaryPosition} · Age {target.age} · {target.scouted ? `OVR ${target.ovr}` : "OVR undiscovered"}</p>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div><label className="label">Weekly wage</label><input className="input-field" type="text" inputMode="numeric" placeholder="e.g. 20k" value={weeklyWage} onChange={(e) => setWeeklyWage(e.target.value)} /><p className="mt-1 text-[11px] text-[#7f8c98]">{parsedPreview(weeklyWage) ? `Converted: ${parsedPreview(weeklyWage)} / week` : "Use 20k, 1.2m, or 120000"}</p></div>
              <div><label className="label">Signing bonus</label><input className="input-field" type="text" inputMode="numeric" placeholder="e.g. 100k" value={signingBonus} onChange={(e) => setSigningBonus(e.target.value)} /><p className="mt-1 text-[11px] text-[#7f8c98]">{parsedPreview(signingBonus) ? `Converted: ${parsedPreview(signingBonus)}` : "Use 100k, 1m, or 0"}</p></div>
              <div><label className="label">Guaranteed matches / season</label><input className="input-field" type="number" min={0} max={38} value={guaranteedMatches} onChange={(e) => setGuaranteedMatches(e.target.value)} /></div>
              <div><label className="label">Contract length (seasons)</label><input className="input-field" type="number" min={1} max={5} value={contractLength} onChange={(e) => setContractLength(e.target.value)} /></div>
              <div className="sm:col-span-2">
                <label className="label">Squad role</label>
                <select className="input-field" value={squadRole} onChange={(e) => setSquadRole(e.target.value)}>
                  <option value="key_player">Key Player</option>
                  <option value="starter">Starter</option>
                  <option value="rotation">Rotation</option>
                  <option value="prospect">Prospect</option>
                  <option value="backup">Backup</option>
                </select>
              </div>
            </div>
            <p className="mt-4 text-[12px] leading-6 text-[#8d99a6]">
              The player will evaluate wage, signing bonus, role, minutes, contract length and club fit. The signing bonus is only deducted if the player accepts.
            </p>
            {notice && (
              <div className={`mt-4 rounded-lg border px-4 py-3 text-sm ${notice.type === "ok" ? "border-[#7ee6c3]/25 bg-[#7ee6c3]/[0.06] text-[#d7f5ea]" : "border-[#ff6f6a]/25 bg-[#ff6f6a]/[0.06] text-[#ffbfba]"}`}>
                {notice.text}
              </div>
            )}
            <div className="mt-6 flex flex-wrap gap-3">
              <button className="btn-primary px-5 py-3 text-[13px]" disabled={busy === "sign"} onClick={submitSign}>{busy === "sign" ? "Submitting..." : "Submit offer"}</button>
              <button className="btn-secondary px-5 py-3 text-[13px]" disabled={busy === "sign"} onClick={() => setTarget(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
