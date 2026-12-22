"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/AppShell";

type ChatMessage = {
  id: string;
  userId: string;
  managerName: string;
  clubName: string;
  body: string;
  createdAt: string;
};

function fmtTime(iso: string) {
  const d = new Date(iso);
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}
function fmtDay(iso: string) {
  const d = new Date(iso);
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short" });
}

function chatBackupKey(serverId: string) { return `pd_chat_backup_v1:${serverId}`; }
function loadChatBackup(serverId: string): ChatMessage[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(chatBackupKey(serverId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((m: any) => m && typeof m.id === "string" && typeof m.body === "string") : [];
  } catch { return []; }
}
function saveChatBackup(serverId: string, messages: ChatMessage[]) {
  if (typeof window === "undefined") return;
  try { localStorage.setItem(chatBackupKey(serverId), JSON.stringify(messages.slice(-300))); } catch {}
}
function mergeMessages(...groups: ChatMessage[][]): ChatMessage[] {
  const seen = new Set<string>();
  const out: ChatMessage[] = [];
  for (const g of groups) {
    for (const m of g) {
      if (!m?.id || seen.has(m.id)) continue;
      seen.add(m.id);
      out.push(m);
    }
  }
  out.sort((x, y) => new Date(x.createdAt).getTime() - new Date(y.createdAt).getTime());
  return out.slice(-300);
}

export default function ChatPage() {
  const router = useRouter();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [meUserId, setMeUserId] = useState<string | null>(null);
  const [serverName, setServerName] = useState("");
  const [myClubName, setMyClubName] = useState("");
  const listRef = useRef<HTMLDivElement | null>(null);
  const lastIdRef = useRef<string | null>(null);
  const stickToBottomRef = useRef(true);
  const serverIdRef = useRef<string | null>(null);

  const scrollToBottom = (force = false) => {
    const el = listRef.current;
    if (!el) return;
    if (force || stickToBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  };

  const markRead = useCallback(async () => {
    await fetch("/api/chat/read", { method: "POST" }).catch(() => {});
  }, []);

  const load = useCallback(async (initial = false) => {
    try {
      const after = !initial && lastIdRef.current ? `&after=${encodeURIComponent(lastIdRef.current)}` : "";
      const res = await fetch(`/api/chat?limit=100${after}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (json.error === "NO_CLUB") { router.push("/servers"); return; }
        throw new Error(json.error || "Failed to load chat.");
      }
      const sid = (json.server?.id as string | undefined) || serverIdRef.current;
      if (sid) serverIdRef.current = sid;
      setServerName(json.server?.name || "");
      setMeUserId(json.me?.userId || null);
      setMyClubName(json.me?.clubName || "");
      const incoming = (json.messages || []) as ChatMessage[];
      if (initial) {
        const backup = sid ? loadChatBackup(sid) : [];
        const merged = mergeMessages(backup, incoming);
        setMessages(merged);
        if (sid) saveChatBackup(sid, merged);
      } else if (incoming.length > 0) {
        setMessages((prev) => {
          const merged = mergeMessages(prev, incoming);
          const id = serverIdRef.current;
          if (id) saveChatBackup(id, merged);
          return merged;
        });
      } else if (initial) {
        const backup = sid ? loadChatBackup(sid) : [];
        if (backup.length > 0) setMessages(backup);
      }
      if (incoming.length > 0) {
        lastIdRef.current = incoming[incoming.length - 1].id;
      } else if (initial && incoming.length === 0) {
        lastIdRef.current = null;
      }
      setError(null);
      if (initial) {
        setTimeout(() => scrollToBottom(true), 30);
        void markRead();
      } else if (incoming.length > 0) {
        setTimeout(() => scrollToBottom(false), 30);
        // Mark read when new messages arrive while viewing.
        void markRead();
      }
    } catch (e) {
      if (initial) setError(e instanceof Error ? e.message : "Failed to load chat.");
    } finally {
      if (initial) setLoading(false);
    }
  }, [router, markRead]);

  useEffect(() => { void load(true); }, [load]);
  useEffect(() => {
    const t = setInterval(() => { void load(false); }, 4000);
    return () => clearInterval(t);
  }, [load]);

  async function send() {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setNotice(null);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to send message.");
      const msg = json.message as ChatMessage;
      setMessages((prev) => {
        const merged = mergeMessages(prev, [msg]);
        const sid = serverIdRef.current;
        if (sid) saveChatBackup(sid, merged);
        return merged;
      });
      lastIdRef.current = msg.id;
      setText("");
      stickToBottomRef.current = true;
      setTimeout(() => scrollToBottom(true), 20);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Failed to send message.");
    } finally {
      setSending(false);
    }
  }

  async function report(messageId: string) {
    setNotice(null);
    try {
      const res = await fetch("/api/chat/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messageId }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to report message.");
      setNotice("Message reported. Moderation review has been logged.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Failed to report message.");
    }
  }

  function onScroll() {
    const el = listRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottomRef.current = distance < 80;
  }

  // group by day for separators
  let lastDay = "";

  return (
    <AppShell active="chat">
      <div className="mx-auto max-w-[1400px] px-5 py-6 md:px-8">
        <div className="page-hero">
          <div className="page-hero-inner">
            <div>
              <p className="page-kicker">League Communication</p>
              <h1 className="page-title mt-4 text-4xl sm:text-5xl md:text-6xl">Server Chat</h1>
              <p className="page-sub mt-4 max-w-2xl">
                {serverName ? `${serverName} — ` : ""}Real-time room for managers in the same league. Messages are scoped to this server only.
              </p>
            </div>
            <div className="stat-block min-w-[220px]">
              <p className="stat-label">Posting as</p>
              <p className="mt-2 font-display text-xl font-700 uppercase text-[#f3f6f8]">{myClubName || "Your club"}</p>
              <p className="mt-1 text-xs text-[#8d99a6]">Identity verified by your account.</p>
            </div>
          </div>
        </div>

        {notice && <div className="mt-4 rounded-lg border border-white/10 bg-white/[0.04] px-4 py-3 text-sm text-[#dce5ee]">{notice}</div>}
        {error && <div className="mt-4 rounded-lg border border-[#ff6f6a]/25 bg-[#ff6f6a]/[0.06] px-4 py-3 text-sm text-[#ffbfba]">{error}</div>}

        <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
          <div className="panel rounded-xl overflow-hidden flex flex-col min-h-[68vh]">
            <div className="flex items-center justify-between gap-3 border-b border-white/8 px-5 py-4 bg-white/[0.02]">
              <div>
                <p className="font-display text-sm font-700 uppercase tracking-[0.08em] text-[#f3f6f8]">{serverName || "League chat"}</p>
                <p className="mt-1 text-[11px] text-[#8d99a6]">Managers in this server only · updates every few seconds</p>
              </div>
              <div className="flex items-center gap-2 text-[11px] text-[#8d99a6]">
                <span className="inline-block h-2 w-2 rounded-full bg-[#7ee6c3] animate-pulse" />
                Live
              </div>
            </div>

            <div ref={listRef} onScroll={onScroll} className="flex-1 overflow-y-auto px-5 py-5 space-y-4 bg-[linear-gradient(180deg,rgba(0,0,0,0.10),rgba(0,0,0,0.0))]">
              {loading ? (
                <div className="flex min-h-[320px] items-center justify-center"><div className="text-center"><div className="spinner mx-auto" /><p className="font-display mt-4 text-[11px] tracking-[0.22em] text-[#8d99a6] uppercase">Loading messages</p></div></div>
              ) : messages.length === 0 ? (
                <div className="flex min-h-[320px] items-center justify-center text-center">
                  <div>
                    <p className="font-display text-2xl font-700 uppercase text-[#f3f6f8]">No messages yet</p>
                    <p className="mt-2 text-sm text-[#98a6b3]">Start the conversation with other managers in your league.</p>
                  </div>
                </div>
              ) : (
                messages.map((m) => {
                  const day = fmtDay(m.createdAt);
                  const showDay = day !== lastDay;
                  lastDay = day;
                  const mine = m.userId === meUserId;
                  return (
                    <div key={m.id}>
                      {showDay && (
                        <div className="my-4 flex items-center gap-3">
                          <div className="h-px flex-1 bg-white/8" />
                          <span className="text-[10px] tracking-[0.16em] text-[#7f8c98] uppercase">{day}</span>
                          <div className="h-px flex-1 bg-white/8" />
                        </div>
                      )}
                      <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                        <div className={`max-w-[min(720px,92%)] rounded-xl border px-4 py-3 ${mine ? "border-[#f5c86a]/20 bg-[#f5c86a]/[0.08]" : "border-white/8 bg-white/[0.04]"}`}>
                          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                            <span className={`font-display text-[12px] font-700 uppercase tracking-[0.04em] ${mine ? "text-[#f5d37a]" : "text-[#f3f6f8]"}`}>{m.managerName}</span>
                            <span className="text-[10px] tracking-[0.12em] text-[#8d99a6] uppercase">{m.clubName}</span>
                            <span className="ml-auto text-[10px] text-[#7f8c98]">{fmtTime(m.createdAt)}</span>
                          </div>
                          <p className="mt-2 whitespace-pre-wrap break-words text-[14px] leading-7 text-[#dbe5ee]">{m.body}</p>
                          {!mine && (
                            <div className="mt-2 flex justify-end">
                              <button onClick={() => report(m.id)} className="text-[10px] tracking-[0.1em] text-[#7f8c98] uppercase hover:text-[#ffb2ae]">Report</button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="border-t border-white/8 p-4 bg-[#0d1218]">
              <div className="flex gap-3">
                <textarea
                  className="input-field min-h-[52px] max-h-40 resize-y py-3"
                  placeholder="Message your league..."
                  value={text}
                  maxLength={500}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void send();
                    }
                  }}
                />
                <button className="btn-primary self-end px-5 py-3 text-[13px]" disabled={sending || !text.trim()} onClick={() => void send()}>
                  {sending ? "..." : "Send"}
                </button>
              </div>
              <div className="mt-2 flex items-center justify-between gap-3 text-[11px] text-[#7f8c98]">
                <span>Enter to send · Shift+Enter for new line</span>
                <span>{text.length}/500</span>
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <div className="panel rounded-xl p-5">
              <p className="font-display text-[11px] tracking-[0.22em] text-[#f5c86a] uppercase">Room rules</p>
              <ul className="mt-4 space-y-3 text-sm leading-6 text-[#b7c4ce]">
                <li>• Chat is visible only to managers in this server.</li>
                <li>• Your name and club are verified automatically.</li>
                <li>• Keep messages respectful and game-related.</li>
                <li>• Use Report on abusive messages.</li>
              </ul>
            </div>
            <div className="panel rounded-xl p-5">
              <p className="font-display text-[11px] tracking-[0.22em] text-[#8d99a6] uppercase">Tips</p>
              <p className="mt-3 text-sm leading-6 text-[#b7c4ce]">Use chat to negotiate transfers, announce listings, or talk matchups. For transfer offers, use the Transfer Market so deals are atomic and secure.</p>
              <button className="btn-secondary mt-4 px-4 py-2.5 text-[12px]" onClick={() => router.push("/dashboard/transfers")}>Open transfer market</button>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
