"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AppShell } from "@/components/AppShell";

type ScoutingJob = {
  id: string;
  status: "PENDING" | "COMPLETED";
  requestedAt: string;
  readyAt: string;
  completedAt: string | null;
  freeAgent: {
    id: string;
    name: string;
    age: number;
    nationality: string;
    mainPosition: string;
    secondaryPosition: string;
    status: string;
    ovr: number | null;
    potential: number | null;
  };
  report: null | {
    name: string;
    age: number;
    nationality: string;
    position: string;
    secondaryPosition: string;
    ovr: number;
    potential: number;
    attributes: Array<{ label: string; value: number }>;
    summary: string;
    strengths: string[];
    risks: string[];
    playstyles?: string[];
    playstyleIds?: string[];
  };
};

function fmtDate(iso: string | null) {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

function timeLeft(iso: string) {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return "Ready soon";
  const mins = Math.ceil(ms / 60000);
  if (mins < 60) return `~${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `~${h}h ${m}m`;
}

function ScoutingContent() {
  const router = useRouter();
  const search = useSearchParams();
  const focusId = search.get("report");
  const [jobs, setJobs] = useState<ScoutingJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(focusId);
  const selectedRef = useRef<string | null>(focusId);

  useEffect(() => { selectedRef.current = selected; }, [selected]);

  const load = useCallback(async (silent = false) => {
    if (!silent) setError(null);
    try {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), 20000);
      const res = await fetch("/api/free-agents/scouting", { cache: "no-store", signal: ac.signal }).finally(() => clearTimeout(t));
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (json.error === "NO_CLUB") { router.push("/servers"); return; }
        throw new Error(json.error || "Failed to load scouting reports.");
      }
      const list = (json.jobs || []) as ScoutingJob[];
      setJobs(list);
      const current = selectedRef.current;
      if (focusId && list.some((j) => j.id === focusId)) {
        setSelected((prev) => prev ?? focusId);
      } else if (!current && list.length > 0) {
        const completed = list.find((j) => j.status === "COMPLETED");
        setSelected(completed?.id || list[0].id);
      } else if (current && !list.some((j) => j.id === current) && list.length > 0) {
        const completed = list.find((j) => j.status === "COMPLETED");
        setSelected(completed?.id || list[0].id);
      }
    } catch (e: any) {
      if (!silent) setError(e?.name === "AbortError" ? "Scouting reports took too long to load. Please retry." : (e instanceof Error ? e.message : "Failed to load scouting reports."));
    } finally {
      setLoading(false);
    }
  }, [router, focusId]);

  useEffect(() => { void load(); }, [load]);

  // Auto-refresh while there are pending jobs
  useEffect(() => {
    if (!jobs.some((j) => j.status === "PENDING")) return;
    const t = setInterval(() => { void load(true); }, 20000);
    return () => clearInterval(t);
  }, [jobs, load]);

  const selectedJob = jobs.find((j) => j.id === selected) || null;
  const pending = jobs.filter((j) => j.status === "PENDING");
  const completed = jobs.filter((j) => j.status === "COMPLETED");

  return (
    <AppShell active="scouting">
      <div className="mx-auto max-w-[1680px] px-5 py-6 md:px-8">
        <div className="page-hero">
          <div className="page-hero-inner">
            <div>
              <p className="page-kicker">Recruitment Intelligence</p>
              <h1 className="page-title mt-4 text-4xl sm:text-5xl md:text-6xl">Scouting Reports</h1>
              <p className="page-sub mt-4 max-w-2xl">
                Scouting requests are processed in the background. Reports usually arrive within 1-2 hours and reveal hidden attributes for your eyes only.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="stat-block"><p className="stat-label">Pending</p><p className="stat-value stat-value-gold mt-2">{pending.length}</p></div>
              <div className="stat-block"><p className="stat-label">Completed</p><p className="stat-value mt-2">{completed.length}</p></div>
              <div className="stat-block"><p className="stat-label">Total</p><p className="stat-value mt-2">{jobs.length}</p></div>
            </div>
          </div>
        </div>

        {notice && <div className="mt-5 rounded-lg border border-[#7ee6c3]/25 bg-[#7ee6c3]/[0.06] px-4 py-3 text-sm text-[#d7f5ea]">{notice}</div>}
        {error && <div className="mt-5 rounded-lg border border-[#ff6f6a]/25 bg-[#ff6f6a]/[0.06] px-4 py-3 text-sm text-[#ffbfba]">{error}</div>}

        {loading ? (
          <div className="mt-10 panel rounded-2xl p-10 text-center"><div className="spinner mx-auto" /><p className="font-display mt-5 text-[12px] tracking-[0.24em] text-[#8d99a6] uppercase">Loading scouting reports</p></div>
        ) : jobs.length === 0 ? (
          <div className="mt-8 panel rounded-2xl p-10 text-center">
            <p className="font-display text-2xl font-700 uppercase text-[#f3f6f8]">No scouting reports yet</p>
            <p className="mt-3 text-sm text-[#98a6b3]">Visit the Free Agents market and request a scouting report on a player.</p>
            <button className="btn-primary mt-6 px-5 py-3 text-[13px]" onClick={() => router.push("/dashboard/free-agents")}>Open free agents</button>
          </div>
        ) : (
          <div className="mt-6 grid gap-6 xl:grid-cols-[420px_minmax(0,1fr)]">
            <div className="panel rounded-2xl p-4">
              <div className="flex items-center justify-between gap-3 border-b border-white/8 pb-4">
                <div>
                  <p className="section-kicker">Reports</p>
                  <p className="mt-2 text-sm text-[#98a6b3]">Select a request to view details.</p>
                </div>
                <button className="btn-secondary px-3 py-2 text-[11px]" onClick={() => void load()}>Refresh</button>
              </div>
              <div className="mt-3 space-y-2 max-h-[70vh] overflow-auto pr-1">
                {jobs.map((job) => {
                  const active = selected === job.id;
                  return (
                    <button
                      key={job.id}
                      onClick={() => setSelected(job.id)}
                      className={`w-full rounded-lg border p-4 text-left transition ${active ? "border-[#f5c86a]/30 bg-[#f5c86a]/[0.07]" : "border-white/8 bg-white/[0.02] hover:border-white/16"}`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-display text-base font-700 uppercase text-[#f3f6f8]">{job.freeAgent.name}</p>
                          <p className="mt-1 text-[12px] text-[#95a3af]">{job.freeAgent.mainPosition} · Age {job.freeAgent.age} · {job.freeAgent.nationality}</p>
                        </div>
                        <span className={`rounded px-2 py-1 text-[9px] font-800 tracking-[0.1em] uppercase ${job.status === "COMPLETED" ? "bg-[#7ee6c3]/10 text-[#7ee6c3] border border-[#7ee6c3]/20" : "bg-[#f5c86a]/10 text-[#f5c86a] border border-[#f5c86a]/20"}`}>
                          {job.status === "COMPLETED" ? "Ready" : "Pending"}
                        </span>
                      </div>
                      <div className="mt-3 flex items-center justify-between gap-3 text-[11px] text-[#8d99a6]">
                        <span>Requested {fmtDate(job.requestedAt)}</span>
                        <span>{job.status === "COMPLETED" ? `OVR ${job.freeAgent.ovr}` : timeLeft(job.readyAt)}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="panel panel-accent-top rounded-2xl p-5 md:p-6">
              {!selectedJob ? (
                <div className="text-[#98a6b3]">Select a scouting request.</div>
              ) : selectedJob.status === "PENDING" ? (
                <div>
                  <p className="font-display text-[11px] tracking-[0.24em] text-[#f5c86a] uppercase">Scouting in progress</p>
                  <h2 className="font-display mt-3 text-4xl font-700 uppercase text-[#f3f6f8]">{selectedJob.freeAgent.name}</h2>
                  <p className="mt-2 text-sm text-[#98a6b3]">{selectedJob.freeAgent.mainPosition} / {selectedJob.freeAgent.secondaryPosition} · Age {selectedJob.freeAgent.age} · {selectedJob.freeAgent.nationality}</p>
                  <div className="mt-6 grid gap-4 sm:grid-cols-3">
                    <div className="metric-card"><p className="metric-label">Status</p><p className="metric-value text-[1.4rem] text-[#f5c86a]">Pending</p></div>
                    <div className="metric-card"><p className="metric-label">Requested</p><p className="mt-2 text-sm text-[#f3f6f8]">{fmtDate(selectedJob.requestedAt)}</p></div>
                    <div className="metric-card"><p className="metric-label">Expected</p><p className="mt-2 text-sm text-[#f3f6f8]">{fmtDate(selectedJob.readyAt)}</p><p className="mt-1 text-xs text-[#8d99a6]">{timeLeft(selectedJob.readyAt)}</p></div>
                  </div>
                  <div className="mt-6 rounded-lg border border-white/8 bg-white/[0.02] p-5">
                    <p className="text-sm leading-7 text-[#cfd8e1]">Your scout is compiling a full report. Hidden attributes and OVR remain locked until the report is delivered. This page updates automatically.</p>
                  </div>
                </div>
              ) : (
                <div>
                  <div className="flex flex-col gap-4 border-b border-white/8 pb-5 md:flex-row md:items-start md:justify-between">
                    <div>
                      <p className="font-display text-[11px] tracking-[0.24em] text-[#7ee6c3] uppercase">Scouting report complete</p>
                      <h2 className="font-display mt-3 text-4xl font-700 uppercase text-[#f3f6f8]">{selectedJob.report?.name || selectedJob.freeAgent.name}</h2>
                      <p className="mt-2 text-sm text-[#98a6b3]">
                        {selectedJob.report?.position || selectedJob.freeAgent.mainPosition} / {selectedJob.report?.secondaryPosition || selectedJob.freeAgent.secondaryPosition}
                        {" · "}Age {selectedJob.report?.age ?? selectedJob.freeAgent.age}
                        {" · "}{selectedJob.report?.nationality || selectedJob.freeAgent.nationality}
                      </p>
                    </div>
                    <div className="flex gap-3">
                      <div className="player-ovr" style={{ width: 68, height: 68, fontSize: "2rem" }}>{selectedJob.report?.ovr ?? selectedJob.freeAgent.ovr}</div>
                      <div className="rounded-lg border border-white/10 bg-white/[0.03] px-4 py-3 text-center">
                        <p className="font-display text-[9px] tracking-[0.16em] text-[#8d99a6] uppercase">Potential</p>
                        <p className="font-display mt-1 text-2xl font-700 text-[#f3f6f8]">{selectedJob.report?.potential ?? selectedJob.freeAgent.potential}</p>
                      </div>
                    </div>
                  </div>

                  <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_0.9fr]">
                    <div>
                      <p className="font-display text-[11px] tracking-[0.2em] text-[#8d99a6] uppercase">Attributes</p>
                      <div className="mt-4 space-y-3">
                        {(selectedJob.report?.attributes || []).map((attr) => (
                          <div key={attr.label}>
                            <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
                              <span className="text-[#d8e1ea]">{attr.label}</span>
                              <span className="font-display font-700 text-[#f3f6f8]">{attr.value}</span>
                            </div>
                            <div className="h-2 overflow-hidden rounded-full bg-white/8">
                              <div className="h-full rounded-full bg-[linear-gradient(90deg,#cfa44a,#f5d37a)]" style={{ width: `${Math.max(0, Math.min(100, attr.value))}%` }} />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                    <div>
                      <p className="font-display text-[11px] tracking-[0.2em] text-[#8d99a6] uppercase">Scout summary</p>
                      <div className="mt-4 rounded-lg border border-white/8 bg-white/[0.02] p-4">
                        <p className="text-sm leading-7 text-[#d8e1ea]">{selectedJob.report?.summary || "Report summary unavailable."}</p>
                      </div>
                      <div className="mt-4 grid gap-3 sm:grid-cols-2">
                        <div className="rounded-lg border border-[#7ee6c3]/15 bg-[#7ee6c3]/[0.04] p-4">
                          <p className="font-display text-[10px] tracking-[0.16em] text-[#7ee6c3] uppercase">Strengths</p>
                          <ul className="mt-3 space-y-2 text-sm text-[#d7ece4]">
                            {(selectedJob.report?.strengths || []).map((s) => <li key={s}>• {s}</li>)}
                          </ul>
                        </div>
                        <div className="rounded-lg border border-[#f5c86a]/15 bg-[#f5c86a]/[0.04] p-4">
                          <p className="font-display text-[10px] tracking-[0.16em] text-[#f5c86a] uppercase">Notes</p>
                          <ul className="mt-3 space-y-2 text-sm text-[#efe3c8]">
                            {(selectedJob.report?.risks && selectedJob.report.risks.length > 0 ? selectedJob.report.risks : ["No major concerns flagged."]).map((s) => <li key={s}>• {s}</li>)}
                          </ul>
                        </div>
                      </div>
                      <div className="mt-4 rounded-lg border border-white/8 bg-white/[0.02] p-4">
                        <p className="font-display text-[10px] tracking-[0.16em] text-[#8d99a6] uppercase">Playstyles</p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          {(selectedJob.report?.playstyles && selectedJob.report.playstyles.length > 0) ? selectedJob.report.playstyles.map((ps) => (
                            <span key={ps} className="rounded border border-[#f5c86a]/20 bg-[#f5c86a]/[0.06] px-2 py-1 text-[10px] text-[#f0e2b8]">{ps}</span>
                          )) : <span className="text-sm text-[#8d99a6]">No standout playstyle identified.</span>}
                        </div>
                      </div>
                      <div className="mt-5 flex flex-wrap gap-3">
                        {selectedJob.freeAgent.status === "AVAILABLE" ? (
                          <button className="btn-primary px-5 py-3 text-[13px]" onClick={() => router.push(`/dashboard/free-agents?sign=${selectedJob.freeAgent.id}`)}>Make contract offer</button>
                        ) : (
                          <button className="btn-secondary px-5 py-3 text-[13px]" disabled>Player no longer available</button>
                        )}
                        <button className="btn-secondary px-5 py-3 text-[13px]" onClick={() => router.push(`/dashboard/free-agents?focus=${selectedJob.freeAgent.id}`)}>Open in free agents</button>
                      </div>
                      <p className="mt-4 text-[11px] text-[#7f8c98]">Report delivered {fmtDate(selectedJob.completedAt)}. Hidden attributes are shown only in this scouted report.</p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}

export default function ScoutingPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-[#090c10] flex items-center justify-center text-[#98a6b3]">Loading scouting...</main>}>
      <ScoutingContent />
    </Suspense>
  );
}
