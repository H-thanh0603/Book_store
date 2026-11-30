"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Send } from "lucide-react";
import { csrfHeaders } from "@/lib/csrf-client";

type SupportConversation = { id: string; subject: string | null; status: "OPEN" | "ESCALATED" | "CLOSED"; lastMessageAt: string };
type SupportMessage = { id: string; kind: "USER" | "STAFF" | "BOT"; body: string; createdAt: string };

export function SupportPanel() {
  const [conversation, setConversation] = useState<SupportConversation | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  async function load() {
    try {
      const res = await fetch("/api/storefront/support");
      if (!res.ok) return;
      const data = await res.json();
      setConversation(data.conversation ?? null);
      setMessages(data.messages ?? []);
    } catch {
      // Polling failure is transient; the next tick retries without replacing the thread.
    }
  }

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 10_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages.length]);

  async function send() {
    const text = draft.trim();
    if (!text || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/storefront/support", {
        method: "POST",
        headers: { "content-type": "application/json", ...(await csrfHeaders()) },
        body: JSON.stringify({ body: text }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.message ?? "Không gửi được tin nhắn");
        return;
      }
      setDraft("");
      await load();
    } catch {
      setError("Lỗi mạng khi gửi tin nhắn");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3" aria-labelledby="support-title">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="support-title" className="font-serif font-bold text-base text-slate-900">Hỗ trợ khách hàng</h2>
          <p className="text-xs text-slate-500 mt-1 leading-relaxed">
            Nhắn cho nhân viên Melio khi cần đổi trả, tra cứu đơn hoặc tư vấn thêm. Ghi “gặp người thật” để ưu tiên chuyển nhân viên.
          </p>
        </div>
        {conversation ? <StatusPill status={conversation.status} /> : null}
      </div>

      <div ref={listRef} className="max-h-64 overflow-y-auto rounded-xl bg-slate-50 border border-slate-100 p-3 space-y-2" aria-live="polite">
        {messages.length === 0 ? (
          <p className="text-xs text-slate-500 text-center py-6">Chưa có tin nhắn. Hãy gửi yêu cầu đầu tiên của bạn.</p>
        ) : messages.map((message) => (
          <div key={message.id} className={`flex ${message.kind === "USER" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-xs leading-relaxed border ${
              message.kind === "USER"
                ? "bg-[#8c2d19] text-white border-[#7a2816]"
                : message.kind === "STAFF"
                  ? "bg-white text-slate-800 border-slate-200"
                  : "bg-amber-50 text-amber-900 border-amber-100"
            }`}>
              {message.kind === "BOT" ? <span className="block text-[10px] font-bold uppercase tracking-wide opacity-70 mb-0.5">Trợ lý tự động</span> : null}
              {message.body}
            </div>
          </div>
        ))}
      </div>

      {error ? <p className="text-xs text-rose-700" role="alert">{error}</p> : null}
      <div className="flex gap-2">
        <label htmlFor="support-message" className="sr-only">Nhập tin nhắn hỗ trợ</label>
        <input
          id="support-message"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void send(); } }}
          maxLength={2000}
          placeholder="Nhập tin nhắn..."
          className="flex-1 min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#8c2d19]/20"
        />
        <button
          type="button"
          onClick={() => void send()}
          disabled={busy || !draft.trim()}
          aria-label="Gửi tin nhắn hỗ trợ"
          className="px-3 py-2 rounded-xl bg-[#8c2d19] text-white text-xs font-bold hover:bg-[#7a2816] disabled:opacity-50 cursor-pointer"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Send className="w-4 h-4" aria-hidden="true" />}
        </button>
      </div>
    </section>
  );
}

function StatusPill({ status }: { status: SupportConversation["status"] }) {
  const cls = status === "ESCALATED"
    ? "bg-amber-100 text-amber-800"
    : status === "CLOSED"
      ? "bg-slate-200 text-slate-600"
      : "bg-emerald-100 text-emerald-800";
  const label = status === "ESCALATED" ? "Đang chuyển nhân viên" : status === "CLOSED" ? "Đã đóng" : "Đang mở";
  return <span className={`shrink-0 px-2 py-1 rounded-full text-[10px] font-bold ${cls}`}>{label}</span>;
}
