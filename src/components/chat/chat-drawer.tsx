"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { History, Maximize2, MessageCircle, Minus, SquarePen, X } from "lucide-react";
import { formatINR } from "@/lib/finance";
import type { Change } from "@/lib/ledger";
import type { MessageMeta } from "@/lib/chat/engine";
import { Markdown } from "./markdown";

type Msg = {
  id: string;
  role: "user" | "assistant";
  content: string;
  meta?: MessageMeta | null;
  undone?: boolean;
  pending?: boolean;
  error?: boolean;
};
type Thread = { id: string; title: string; updatedAt: string };

const LS_OPEN = "kharcha.chat.open";
const LS_MIN = "kharcha.chat.min";
const LS_THREAD = "kharcha.chat.thread";

const SUGGESTIONS = [
  "Salary 85767 received. Rent 17000, SIP 2000, LIC 5000 unpaid. Paid Shaun 8600 back.",
  "Keep 23k repayment as optional income",
  "Next month my expenses will be rent 17k, food 25k, SIP, LIC, YouTube, OpenAI, Netflix, 3500 recharge, 1500 travel",
  "What if I buy a 16k gold coin this month?",
];

function readLS(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeLS(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {}
}

export function ChatDrawer({ chatReady }: { chatReady: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // Desktop/tablet only: collapse the panel to a small bar without losing the conversation.
  const [minimized, setMinimized] = useState(false);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [threads, setThreads] = useState<Thread[] | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [loadingThread, setLoadingThread] = useState(false);
  const [slow, setSlow] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const idCounter = useRef(0);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Restore open state + last thread.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpen(readLS(LS_OPEN) === "1");
    setMinimized(readLS(LS_MIN) === "1");
    setThreadId(readLS(LS_THREAD));
  }, []);

  const setMinPersist = (v: boolean) => {
    setMinimized(v);
    writeLS(LS_MIN, v ? "1" : "0");
  };

  const setOpenPersist = (v: boolean) => {
    setOpen(v);
    writeLS(LS_OPEN, v ? "1" : "0");
    if (v) setMinPersist(false);
  };

  // Which thread the visible messages belong to (guards against slow/stale responses).
  const loadedFor = useRef<string | null>(null);

  const loadThread = useCallback(async (id: string) => {
    loadedFor.current = id;
    setLoadingThread(true);
    try {
      const res = await fetch(`/api/chat/threads/${id}`);
      if (loadedFor.current !== id) return; // user switched chats meanwhile
      if (!res.ok) {
        loadedFor.current = null;
        setThreadId(null);
        writeLS(LS_THREAD, null);
        setMessages([]);
        return;
      }
      const data = await res.json();
      if (loadedFor.current === id) setMessages(data.messages);
    } finally {
      if (loadedFor.current === id || loadedFor.current === null) setLoadingThread(false);
    }
  }, []);

  useEffect(() => {
    if (open && threadId && loadedFor.current !== threadId) void loadThread(threadId);
  }, [open, threadId, loadThread]);

  const loadThreads = useCallback(async () => {
    const res = await fetch("/api/chat/threads");
    if (res.ok) setThreads((await res.json()).threads);
  }, []);

  // Groq's free plan allows ~2 messages a minute; tell the user when we're waiting on it.
  useEffect(() => {
    if (!sending) return;
    const t = setTimeout(() => setSlow(true), 8000);
    return () => {
      clearTimeout(t);
      setSlow(false);
    };
  }, [sending]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, open]);

  useEffect(() => {
    if (open && !minimized && !showHistory) inputRef.current?.focus();
  }, [open, minimized, showHistory]);

  const newChat = () => {
    loadedFor.current = null;
    setLoadingThread(false);
    setThreadId(null);
    writeLS(LS_THREAD, null);
    setMessages([]);
    setShowHistory(false);
  };

  const openThread = (id: string) => {
    setThreadId(id);
    writeLS(LS_THREAD, id);
    setMessages([]);
    setShowHistory(false);
  };

  const deleteThread = async (id: string) => {
    if (!confirm("Delete this chat? (Your entries stay saved.)")) return;
    await fetch(`/api/chat/threads/${id}`, { method: "DELETE" });
    if (id === threadId) newChat();
    void loadThreads();
  };

  // Shown in the minimised bar.
  const lastReply = [...messages]
    .reverse()
    .find((m) => m.role === "assistant")
    ?.content.replace(/[*#\s]+/g, " ")
    .trim();

  const send = async (text: string) => {
    const t = text.trim();
    if (!t || sending) return;
    setInput("");
    setSending(true);
    const tempId = `tmp-${++idCounter.current}`;
    setMessages((m) => [...m, { id: tempId, role: "user", content: t, pending: true }]);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: t, threadId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessages((m) => [
          ...m.map((x) => (x.id === tempId ? { ...x, pending: false } : x)),
          { id: `err-${++idCounter.current}`, role: "assistant", content: data.error ?? "Something went wrong.", error: true },
        ]);
        return;
      }
      loadedFor.current = data.threadId;
      setThreadId(data.threadId);
      writeLS(LS_THREAD, data.threadId);
      setMessages((m) => [
        ...m.filter((x) => x.id !== tempId),
        { ...data.userMessage },
        { ...data.assistantMessage },
      ]);
      if (data.assistantMessage.meta?.items?.length) router.refresh();
    } catch {
      setMessages((m) => [
        ...m.map((x) => (x.id === tempId ? { ...x, pending: false } : x)),
        { id: `err-${++idCounter.current}`, role: "assistant", content: "Network error — please try again.", error: true },
      ]);
    } finally {
      setSending(false);
    }
  };

  const undo = async (id: string) => {
    const res = await fetch("/api/chat/undo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messageId: id }),
    });
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      setMessages((m) => m.map((x) => (x.id === id ? { ...x, undone: true } : x)));
      router.refresh();
      if (data.skipped?.length) {
        alert(`Undone — except ${data.skipped.join(", ")}, which you changed on the website afterwards, so your change was kept.`);
      }
    } else {
      const data = await res.json().catch(() => ({}));
      alert(data.error ?? "Couldn't undo.");
    }
  };

  return (
    <>
      {(!open || minimized) && (
        <button
          onClick={() => setOpenPersist(true)}
          className={`fixed bottom-5 right-5 z-40 items-center gap-2 ${open && minimized ? "flex sm:hidden" : "flex"} rounded-full bg-ink px-5 py-3.5 text-sm font-semibold text-ink-fg shadow-xl shadow-black/15 transition hover:scale-[1.03] sm:bottom-6 sm:right-6`}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
          Chat
        </button>
      )}

      {open && minimized && (
        <div
          role="region"
          aria-label="Chat (minimised)"
          className="fixed bottom-6 right-6 z-50 hidden w-[340px] items-center gap-3 rounded-full border border-border bg-card py-2 pl-2 pr-2 shadow-2xl sm:flex"
        >
          <button
            onClick={() => setMinPersist(false)}
            className="flex min-w-0 flex-1 items-center gap-3 text-left"
            aria-label="Open chat"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ink text-ink-fg">
              <MessageCircle size={17} />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold">Kharcha chat</span>
              <span className="block truncate text-xs text-muted">
                {sending ? "Thinking…" : (lastReply ?? "Click to open")}
              </span>
            </span>
          </button>
          <button className="icon-btn h-9 w-9" onClick={() => setMinPersist(false)} aria-label="Expand chat" title="Expand">
            <Maximize2 size={15} />
          </button>
          <button className="icon-btn h-9 w-9" onClick={() => setOpenPersist(false)} aria-label="Close chat" title="Close">
            <X size={15} />
          </button>
        </div>
      )}

      {open && !minimized && (
        <section
          aria-label="Chat"
          className="fixed inset-0 z-50 flex flex-col bg-card sm:inset-auto sm:bottom-4 sm:right-4 sm:h-[min(720px,calc(100dvh-2rem))] sm:w-[440px] sm:overflow-hidden sm:rounded-[28px] sm:border sm:border-border sm:shadow-2xl 2xl:w-[480px]"
        >
          {/* Header */}
          <div className="flex items-center gap-1 border-b border-border/70 px-3 py-2.5">
            <button
              className={`btn-ghost px-3 py-1.5 text-xs ${showHistory ? "bg-card-2" : ""}`}
              onClick={() => {
                setShowHistory((v) => !v);
                void loadThreads();
              }}
              aria-pressed={showHistory}
              title="Past chats"
            >
              <History size={15} /> History
            </button>
            <div className="min-w-0 flex-1 truncate px-1 text-center text-sm font-semibold">
              {showHistory ? "Your chats" : "Kharcha chat"}
            </div>
            <button className="btn-ghost h-9 w-9 p-0" onClick={newChat} aria-label="New chat" title="New chat">
              <SquarePen size={16} />
            </button>
            <button
              className="btn-ghost hidden h-9 w-9 p-0 sm:inline-flex"
              onClick={() => setMinPersist(true)}
              aria-label="Minimise chat"
              title="Minimise"
            >
              <Minus size={17} />
            </button>
            <button className="btn-ghost h-9 w-9 p-0" onClick={() => setOpenPersist(false)} aria-label="Close chat" title="Close">
              <X size={17} />
            </button>
          </div>

          {showHistory ? (
            <div className="flex-1 overflow-y-auto p-2">
              {threads === null ? (
                <p className="p-3 text-sm text-muted">Loading…</p>
              ) : threads.length === 0 ? (
                <p className="p-3 text-sm text-muted">No chats yet.</p>
              ) : (
                <ul className="space-y-1">
                  {threads.map((t) => (
                    <li key={t.id} className="group flex items-center gap-1">
                      <button
                        onClick={() => openThread(t.id)}
                        className={`min-w-0 flex-1 rounded-lg px-3 py-2 text-left text-sm hover:bg-card-2 ${t.id === threadId ? "bg-card-2" : ""}`}
                      >
                        <div className="truncate font-medium">{t.title}</div>
                        <div className="text-xs text-muted">{new Date(t.updatedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</div>
                      </button>
                      <button
                        className="btn-ghost px-2 py-1 text-muted opacity-60 hover:text-bad group-hover:opacity-100"
                        onClick={() => deleteThread(t.id)}
                        aria-label={`Delete chat ${t.title}`}
                      >
                        ✕
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <>
              <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto px-3 py-4">
                {!chatReady && (
                  <div className="rounded-xl bg-warn-soft p-3 text-xs text-warn">
                    The AI isn&apos;t connected yet — add <code>GROQ_API_KEY</code> to your environment variables.
                  </div>
                )}
                {loadingThread && <p className="text-center text-sm text-muted">Loading chat…</p>}
                {!loadingThread && messages.length === 0 && (
                  <div className="space-y-3 pt-4">
                    <p className="text-center text-sm text-muted">
                      Type your expenses like you&apos;d tell a friend. I&apos;ll sort them into paid / unpaid and keep
                      your totals updated.
                    </p>
                    <div className="space-y-2">
                      {SUGGESTIONS.map((s) => (
                        <button
                          key={s}
                          onClick={() => send(s)}
                          disabled={sending || !chatReady}
                          className="w-full rounded-2xl border border-border bg-card-2/40 px-3.5 py-2.5 text-left text-xs text-muted transition hover:border-fg/30 hover:text-fg disabled:opacity-50"
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {messages.map((m) => (
                  <MessageBubble key={m.id} m={m} onUndo={undo} />
                ))}
                {sending && (
                  <div className="flex items-center gap-1.5 px-1 text-muted" aria-label="Thinking">
                    <span className="h-2 w-2 animate-bounce rounded-full bg-muted [animation-delay:-0.3s]" />
                    <span className="h-2 w-2 animate-bounce rounded-full bg-muted [animation-delay:-0.15s]" />
                    <span className="h-2 w-2 animate-bounce rounded-full bg-muted" />
                    {slow && (
                      <span className="ml-2 text-xs">Still working — the free AI plan allows about 2 messages a minute…</span>
                    )}
                  </div>
                )}
              </div>

              <form
                className="border-t border-border p-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void send(input);
                }}
              >
                <div className="flex items-end gap-2 rounded-[22px] border border-border bg-card-2/50 p-2 pl-3 focus-within:border-fg/30">
                  <textarea
                    ref={inputRef}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        void send(input);
                      }
                    }}
                    rows={Math.min(5, Math.max(1, input.split("\n").length))}
                    placeholder="e.g. paid rent 17000, netflix 199 unpaid"
                    className="max-h-40 min-h-[24px] flex-1 resize-none bg-transparent px-1 py-1 text-sm outline-none placeholder:text-muted"
                    aria-label="Message"
                  />
                  <button className="btn-primary h-9 w-9 p-0" disabled={sending || !input.trim()} aria-label="Send">
                    ↑
                  </button>
                </div>
                <p className="mt-1.5 text-center text-[11px] text-muted">Enter to send · Shift+Enter for a new line</p>
              </form>
            </>
          )}
        </section>
      )}
    </>
  );
}

function MessageBubble({ m, onUndo }: { m: Msg; onUndo: (id: string) => void }) {
  if (m.role === "user") {
    return (
      <div className="flex justify-end">
        <div className={`max-w-[85%] whitespace-pre-wrap rounded-[20px] rounded-br-md bg-ink px-4 py-2.5 text-sm text-ink-fg ${m.pending ? "opacity-70" : ""}`}>
          {m.content}
        </div>
      </div>
    );
  }
  const items = m.meta?.items ?? [];
  const snaps = m.meta?.snapshots ?? [];
  return (
    <div className="space-y-2">
      <div className={`max-w-[92%] rounded-[20px] rounded-bl-md px-4 py-2.5 text-sm ${m.error ? "bg-bad-soft text-bad" : "bg-card-2"}`}>
        <Markdown text={m.content} />
      </div>
      {items.length > 0 && (
        <div className={`max-w-[92%] rounded-[20px] border border-border p-3.5 text-xs ${m.undone ? "opacity-50" : ""}`}>
          <div className="mb-2 flex items-center justify-between">
            <span className="font-semibold">{m.undone ? "Changes undone" : `${items.length} change${items.length === 1 ? "" : "s"} saved`}</span>
            {!m.undone && (
              <button className="font-medium text-accent hover:underline" onClick={() => onUndo(m.id)}>
                Undo
              </button>
            )}
          </div>
          <ul className="space-y-1">
            {items.map((c, i) => (
              <li key={i} className={`flex gap-2 ${m.undone ? "line-through" : ""}`}>
                <span className={opColor(c)}>{opIcon(c)}</span>
                <span>{c.summary}</span>
              </li>
            ))}
          </ul>
          {!m.undone && snaps.length > 0 && (
            <div className="mt-3 space-y-2 border-t border-border pt-2">
              {snaps.map((s) => (
                <div key={s.month}>
                  <div className="mb-1 font-medium text-muted">{s.label} · totals at that time</div>
                  <div className="grid grid-cols-3 gap-1.5 text-center">
                    <Chip label="Income" value={s.summary.totalIncome} />
                    <Chip label="Expenses" value={s.summary.totalExpenses} />
                    <Chip label="Paid" value={s.summary.paid} />
                    <Chip label="Unpaid" value={s.summary.unpaid} />
                    <Chip label="Need (+buffer)" value={s.summary.needed} accent />
                    <Chip label="Left" value={s.summary.balance} tone={s.summary.balance < 0 ? "bad" : "good"} />
                  </div>
                  {s.summary.optionalIncome > 0 && (
                    <div className="mt-1 text-muted">
                      With optional {formatINR(s.summary.optionalIncome)}: {formatINR(s.summary.balanceWithOptional)} left
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Chip({ label, value, accent, tone }: { label: string; value: number; accent?: boolean; tone?: "good" | "bad" }) {
  return (
    <div className="rounded-xl bg-card-2 px-1.5 py-1.5">
      <div className="text-[10px] text-muted">{label}</div>
      <div className={`num font-semibold ${accent ? "text-fg" : tone === "bad" ? "text-bad" : tone === "good" ? "text-good" : ""}`}>
        {formatINR(value)}
      </div>
    </div>
  );
}

function opIcon(c: Change) {
  return c.op === "create" ? "+" : c.op === "delete" ? "−" : "✎";
}
function opColor(c: Change) {
  return c.op === "create" ? "text-good" : c.op === "delete" ? "text-bad" : "text-info";
}
