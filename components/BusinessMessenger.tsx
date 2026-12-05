"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Search,
  Send,
  ChevronLeft,
  Sparkles,
  UserCheck,
  Receipt,
  ShieldCheck,
  MessageCircle,
  Phone,
  Package,
  Pin,
  X,
  Check,
  ExternalLink,
  Copy,
  Database,
} from "lucide-react";
import { Business } from "@/lib/types";
import { formatKZT } from "@/lib/format";

export interface ChatThreadItem {
  id: string;
  business_id: string;
  session_id: string;
  source: "storefront" | "whatsapp" | "support" | string;
  client_name: string;
  client_phone: string;
  product_id: string;
  product_name: string;
  product_price: number;
  product_image: string;
  ai_paused: boolean;
  is_pinned: boolean;
  unread_business_count: number;
  unread_client_count: number;
  last_message_text: string;
  last_message_at: string;
}

export interface ChatMessageItem {
  id: string;
  thread_id: string;
  sender_role: "client" | "business" | "ai" | "support" | string;
  sender_name: string;
  body: string;
  product_id: string;
  product_name: string;
  product_price: number;
  product_image: string;
  invoice_code: string;
  invoice_title: string;
  invoice_amount: number;
  created_at: string;
}

type SourceFilter = "all" | "storefront" | "whatsapp" | "support";

function formatShortTime(iso: string): string {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    const now = new Date();
    const isToday =
      d.getDate() === now.getDate() &&
      d.getMonth() === now.getMonth() &&
      d.getFullYear() === now.getFullYear();
    if (isToday) {
      return d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
    }
    return d.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" });
  } catch {
    return "";
  }
}

const SETUP_SQL_SNIPPET = `CREATE TABLE IF NOT EXISTS public.tiyin_chat_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  session_id text NOT NULL,
  source text NOT NULL DEFAULT 'storefront',
  client_name text NOT NULL DEFAULT 'Гость с витрины',
  client_phone text NOT NULL DEFAULT '',
  product_id text NOT NULL DEFAULT '',
  product_name text NOT NULL DEFAULT '',
  product_price numeric NOT NULL DEFAULT 0,
  product_image text NOT NULL DEFAULT '',
  ai_paused boolean NOT NULL DEFAULT false,
  is_pinned boolean NOT NULL DEFAULT false,
  unread_business_count integer NOT NULL DEFAULT 0,
  unread_client_count integer NOT NULL DEFAULT 0,
  last_message_text text NOT NULL DEFAULT '',
  last_message_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, session_id)
);

CREATE TABLE IF NOT EXISTS public.tiyin_chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES public.tiyin_chat_threads(id) ON DELETE CASCADE,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  sender_role text NOT NULL DEFAULT 'client',
  sender_name text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  product_id text NOT NULL DEFAULT '',
  product_name text NOT NULL DEFAULT '',
  product_price numeric NOT NULL DEFAULT 0,
  product_image text NOT NULL DEFAULT '',
  invoice_code text NOT NULL DEFAULT '',
  invoice_title text NOT NULL DEFAULT '',
  invoice_amount numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);`;

export function BusinessMessenger({
  accessToken,
  business,
  aiEnabled,
  onUnreadCountChange,
  onOpenAiSettings,
}: {
  accessToken: string;
  business: Business;
  aiEnabled?: boolean;
  onUnreadCountChange?: (count: number) => void;
  onOpenAiSettings?: () => void;
}) {
  const [threads, setThreads] = useState<ChatThreadItem[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [serverAiEnabled, setServerAiEnabled] = useState<boolean | null>(null);

  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [replyText, setReplyText] = useState("");
  const [sending, setSending] = useState(false);
  const [togglingAi, setTogglingAi] = useState(false);

  const [invoiceDrawerOpen, setInvoiceDrawerOpen] = useState(false);
  const [invTitle, setInvTitle] = useState("");
  const [invAmount, setInvAmount] = useState("");
  const [sendingInvoice, setSendingInvoice] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const fetchThreadsAndMessages = useCallback(
    async (threadIdToLoad: string | null, silent = false) => {
      if (!accessToken) return;
      if (!silent) setLoading(true);
      try {
        const qs = threadIdToLoad
          ? `?threadId=${encodeURIComponent(threadIdToLoad)}`
          : "";
        const res = await fetch(`/api/messenger${qs}`, {
          headers: { Authorization: `Bearer ${accessToken}` },
          cache: "no-store",
        });
        const json = await res.json();
        if (res.ok && json.ok) {
          setNeedsSetup(Boolean(json.needsSetup));
          if (typeof json.aiEnabled === "boolean") {
            setServerAiEnabled(json.aiEnabled);
          }
          const list = Array.isArray(json.threads)
            ? (json.threads as ChatThreadItem[])
            : [];
          setThreads(list);
          onUnreadCountChange?.(Number(json.totalUnread || 0));

          if (threadIdToLoad && Array.isArray(json.messages)) {
            setMessages(json.messages as ChatMessageItem[]);
          }
        }
      } catch {
        // ignore transient network errors
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [accessToken, onUnreadCountChange]
  );

  useEffect(() => {
    fetchThreadsAndMessages(activeThreadId, false);
  }, [fetchThreadsAndMessages, activeThreadId]);

  useEffect(() => {
    if (!accessToken || needsSetup) return;
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchThreadsAndMessages(activeThreadId, true);
      }
    }, 4000);
    return () => window.clearInterval(t);
  }, [accessToken, activeThreadId, needsSetup, fetchThreadsAndMessages]);

  useEffect(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages.length, activeThreadId]);

  const effectiveAiEnabled =
    serverAiEnabled !== null ? serverAiEnabled : Boolean(aiEnabled);
  const activeThread = threads.find((t) => t.id === activeThreadId) || null;

  const handleSelectThread = (t: ChatThreadItem) => {
    setActiveThreadId(t.id);
    setInvoiceDrawerOpen(false);
    if (t.product_name) {
      setInvTitle(t.product_name);
      setInvAmount(t.product_price > 0 ? String(t.product_price) : "");
    } else {
      setInvTitle("");
      setInvAmount("");
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = replyText.trim();
    if (!text || !activeThread || sending || !accessToken) return;

    setSending(true);
    setReplyText("");
    try {
      const res = await fetch("/api/messenger", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          action: "business_reply",
          threadId: activeThread.id,
          message: text,
        }),
      });
      const json = await res.json();
      if (res.ok && json.ok && json.message) {
        setMessages((prev) => [...prev, json.message as ChatMessageItem]);
        setThreads((prev) =>
          prev.map((item) =>
            item.id === activeThread.id
              ? {
                  ...item,
                  ai_paused: true,
                  unread_business_count: 0,
                  last_message_text: text,
                  last_message_at: new Date().toISOString(),
                }
              : item
          )
        );
      }
    } finally {
      setSending(false);
    }
  };

  const handleToggleAi = async () => {
    if (!activeThread || togglingAi || !accessToken) return;
    const nextPaused = !activeThread.ai_paused;
    setTogglingAi(true);
    try {
      const res = await fetch("/api/messenger", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          action: "toggle_ai",
          threadId: activeThread.id,
          aiPaused: nextPaused,
        }),
      });
      if (res.ok) {
        setThreads((prev) =>
          prev.map((item) =>
            item.id === activeThread.id ? { ...item, ai_paused: nextPaused } : item
          )
        );
      }
    } finally {
      setTogglingAi(false);
    }
  };

  const handleSendInChatInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread || sendingInvoice || !accessToken) return;
    const title = invTitle.trim();
    const amount = Math.round(Number(invAmount || 0));
    if (!title || amount < 100) return;

    setSendingInvoice(true);
    try {
      const res = await fetch("/api/messenger", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          action: "send_invoice",
          threadId: activeThread.id,
          title,
          amount,
        }),
      });
      const json = await res.json();
      if (res.ok && json.ok && json.message) {
        setMessages((prev) => [...prev, json.message as ChatMessageItem]);
        setInvoiceDrawerOpen(false);
        setInvTitle("");
        setInvAmount("");
        await fetchThreadsAndMessages(activeThread.id, true);
      }
    } finally {
      setSendingInvoice(false);
    }
  };

  if (needsSetup) {
    return (
      <div className="bg-white rounded-[24px] border border-[#E5E5EA] p-6 space-y-4 shadow-xs">
        <div className="flex items-start gap-3">
          <span className="w-10 h-10 rounded-2xl bg-blue-50 text-[#0071E3] flex items-center justify-center shrink-0">
            <Database className="w-5 h-5" />
          </span>
          <div>
            <h2 className="text-base font-bold text-[#1D1D1F]">
              Активируйте таблицы чатов в Supabase (10 секунд)
            </h2>
            <p className="text-xs text-[#86868B] mt-0.5 leading-relaxed">
              Скопируйте SQL ниже и выполните один раз в <strong>Supabase → SQL Editor</strong>, после чего обновлённый мессенджер сразу заработает.
            </p>
          </div>
        </div>

        <pre className="bg-[#111115] text-zinc-200 text-[11px] p-4 rounded-2xl overflow-x-auto leading-relaxed">
          {SETUP_SQL_SNIPPET}
        </pre>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(SETUP_SQL_SNIPPET);
              setCopiedSql(true);
              setTimeout(() => setCopiedSql(false), 2500);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1D1D1F] text-white text-xs font-bold"
          >
            {copiedSql ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            <span>{copiedSql ? "SQL скопирован!" : "Скопировать SQL"}</span>
          </button>
          <button
            type="button"
            onClick={() => fetchThreadsAndMessages(null, false)}
            className="px-4 py-2.5 rounded-xl bg-[#F5F5F7] text-[#1D1D1F] text-xs font-semibold"
          >
            Проверить подключение
          </button>
        </div>
      </div>
    );
  }

  const q = searchQuery.trim().toLowerCase();
  const visibleThreads = threads.filter((t) => {
    if (sourceFilter !== "all" && t.source !== sourceFilter) return false;
    if (q) {
      const hay = `${t.client_name} ${t.client_phone} ${t.product_name} ${t.last_message_text}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const storefrontUnread = threads
    .filter((t) => t.source === "storefront")
    .reduce((s, t) => s + Number(t.unread_business_count || 0), 0);
  const whatsappUnread = threads
    .filter((t) => t.source === "whatsapp")
    .reduce((s, t) => s + Number(t.unread_business_count || 0), 0);

  return (
    <div className="space-y-4">
      <div className={`${activeThread ? "hidden md:flex" : "flex"} items-center justify-between gap-3`}>
        <div>
          <h1 className="text-[24px] font-bold tracking-[-0.025em] text-[#1D1D1F]">
            Чаты и сообщения
          </h1>
          <p className="text-xs sm:text-sm text-[#86868B] mt-0.5">
            Вопросы покупателей с витрины, WhatsApp и связь с поддержкой TIYIN
          </p>
        </div>
        {onOpenAiSettings && (
          <button
            type="button"
            onClick={onOpenAiSettings}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-[#E5E5EA] hover:bg-[#F5F5F7] text-xs font-semibold text-[#1D1D1F] shrink-0 transition"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#0071E3]" />
            <span>Настройки TIYIN AI</span>
          </button>
        )}
      </div>

      <div className="bg-white rounded-[24px] border border-[#E5E5EA] shadow-[0_1px_3px_rgba(0,0,0,0.04)] overflow-hidden grid grid-cols-1 md:grid-cols-[330px_1fr] min-h-[72vh] md:h-[74vh]">
        <div
          className={`${
            activeThread ? "hidden md:flex" : "flex"
          } flex-col border-r border-[#E5E5EA] bg-[#FBFBFD]`}
        >
          <div className="p-3.5 border-b border-[#E5E5EA]/80 space-y-2.5 bg-white">
            <div className="relative">
              <Search className="w-4 h-4 text-[#86868B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Поиск по клиенту, товару..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#F5F5F7] text-xs text-[#1D1D1F] placeholder:text-[#86868B] focus:outline-none focus:ring-2 focus:ring-[#0071E3]/30"
              />
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {[
                { id: "all" as SourceFilter, label: "Все", count: 0 },
                { id: "storefront" as SourceFilter, label: "Витрина", count: storefrontUnread },
                { id: "whatsapp" as SourceFilter, label: "WhatsApp", count: whatsappUnread },
                { id: "support" as SourceFilter, label: "Поддержка", count: 0 },
              ].map((tab) => {
                const active = sourceFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSourceFilter(tab.id)}
                    className={`px-3 py-1.5 rounded-full text-[11px] font-semibold whitespace-nowrap inline-flex items-center gap-1 transition ${
                      active
                        ? "bg-[#1D1D1F] text-white"
                        : "bg-[#F5F5F7] text-[#424245] hover:bg-[#EBEBF0]"
                    }`}
                  >
                    <span>{tab.label}</span>
                    {tab.count > 0 && (
                      <span className="px-1.5 py-0.2 rounded-full bg-[#FF3B30] text-white text-[9px] font-bold">
                        {tab.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {sourceFilter === "whatsapp" && visibleThreads.length === 0 && (
            <div className="p-5 m-3 rounded-2xl bg-emerald-50/80 border border-emerald-200/80 text-xs space-y-1.5">
              <div className="font-bold text-emerald-950 flex items-center gap-1.5">
                <MessageCircle className="w-4 h-4 text-emerald-600" />
                <span>Единое окно для WhatsApp Business API</span>
              </div>
              <p className="text-emerald-900/80 leading-relaxed">
                Как только подключите WhatsApp API к «{business.name}», все входящие сообщения клиентов из WhatsApp будут приходить прямо в этот список с зелёным бейджем.
              </p>
            </div>
          )}

          <div className="flex-1 overflow-y-auto divide-y divide-[#E5E5EA]/60">
            {loading && threads.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#86868B]">
                Загружаем диалоги...
              </div>
            ) : visibleThreads.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <MessageCircle className="w-8 h-8 text-slate-300 mx-auto" />
                <div className="text-xs font-semibold text-[#1D1D1F]">
                  Диалогов пока нет
                </div>
                <p className="text-[11px] text-[#86868B] leading-relaxed">
                  Когда покупатель нажмёт «Чат» на витрине или спросит о товаре, переписка сразу появится здесь.
                </p>
              </div>
            ) : (
              visibleThreads.map((t) => {
                const isSelected = t.id === activeThreadId;
                const isSupport = t.source === "support";
                const isWhatsApp = t.source === "whatsapp";
                const unread = Number(t.unread_business_count || 0);

                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => handleSelectThread(t)}
                    className={`w-full text-left px-3.5 py-3 flex items-start gap-3 transition ${
                      isSelected
                        ? "bg-[#0071E3]/[0.09]"
                        : isSupport
                        ? "bg-amber-50/40 hover:bg-amber-50/70"
                        : "hover:bg-[#F5F5F7]"
                    }`}
                  >
                    {isSupport ? (
                      <div className="w-11 h-11 rounded-2xl bg-[#1D1D1F] text-white flex items-center justify-center shrink-0 shadow-xs">
                        <ShieldCheck className="w-5 h-5 text-[#34C759]" />
                      </div>
                    ) : (
                      <div
                        className={`w-11 h-11 rounded-2xl flex items-center justify-center font-bold text-sm shrink-0 ${
                          isWhatsApp
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-slate-200/80 text-[#1D1D1F]"
                        }`}
                      >
                        {(t.client_name || "К").slice(0, 2).toUpperCase()}
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {t.is_pinned && (
                            <Pin className="w-3 h-3 text-[#0071E3] shrink-0" />
                          )}
                          <span className="text-[13px] font-bold text-[#1D1D1F] truncate">
                            {t.client_name}
                          </span>
                        </div>
                        <span className="text-[10.5px] text-[#86868B] shrink-0">
                          {formatShortTime(t.last_message_at)}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                        <span
                          className={`px-1.5 py-0.2 rounded text-[9.5px] font-bold ${
                            isSupport
                              ? "bg-[#1D1D1F] text-white"
                              : isWhatsApp
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-blue-50 text-[#0071E3]"
                          }`}
                        >
                          {isSupport
                            ? "Поддержка TIYIN"
                            : isWhatsApp
                            ? "WhatsApp"
                            : "Витрина"}
                        </span>

                        {t.product_name && !isSupport && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-slate-100 text-slate-700 text-[9.5px] font-semibold truncate max-w-[140px]">
                            <Package className="w-2.5 h-2.5 shrink-0" />
                            <span className="truncate">{t.product_name}</span>
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 mt-1">
                        <p className="text-xs text-[#86868B] truncate">
                          {t.last_message_text || "Новый диалог"}
                        </p>
                        {unread > 0 && (
                          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#0071E3] text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                            {unread}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div
          className={`${
            activeThread ? "flex" : "hidden md:flex"
          } flex-col bg-[#F5F5F7]/70 h-full overflow-hidden`}
        >
          {!activeThread ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-2.5">
              <div className="w-12 h-12 rounded-2xl bg-white border border-[#E5E5EA] flex items-center justify-center text-[#0071E3] shadow-xs">
                <MessageCircle className="w-6 h-6" />
              </div>
              <div className="text-sm font-bold text-[#1D1D1F]">
                Выберите диалог слева
              </div>
              <p className="text-xs text-[#86868B] max-w-xs leading-relaxed">
                Отвечайте покупателям с витрины, выставляйте счета прямо в переписке или напишите в Поддержку TIYIN.
              </p>
            </div>
          ) : (
            <>
              <div className="px-4 py-3 bg-white border-b border-[#E5E5EA] flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setActiveThreadId(null)}
                    className="md:hidden w-8 h-8 rounded-full bg-[#F5F5F7] flex items-center justify-center text-[#1D1D1F] shrink-0"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>

                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#1D1D1F] truncate flex items-center gap-1.5">
                      <span>{activeThread.client_name}</span>
                      {activeThread.source === "support" && (
                        <ShieldCheck className="w-4 h-4 text-[#34C759] shrink-0" />
                      )}
                    </div>
                    <div className="text-[11px] text-[#86868B] truncate">
                      {activeThread.source === "support"
                        ? "Официальный канал поддержки кабинета TIYIN OS"
                        : activeThread.client_phone || "Покупатель с витрины"}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {activeThread.client_phone &&
                    activeThread.source !== "support" &&
                    activeThread.client_phone.replace(/\D/g, "").length >= 10 && (
                      <a
                        href={`tel:${activeThread.client_phone}`}
                        className="w-8 h-8 rounded-full bg-[#F5F5F7] hover:bg-[#EBEBF0] text-[#1D1D1F] flex items-center justify-center"
                        title="Позвонить клиенту"
                      >
                        <Phone className="w-3.5 h-3.5" />
                      </a>
                    )}

                  {effectiveAiEnabled && activeThread.source !== "support" && (
                    <button
                      type="button"
                      disabled={togglingAi}
                      onClick={handleToggleAi}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1.5 border transition ${
                        activeThread.ai_paused
                          ? "bg-[#1D1D1F] text-white border-[#1D1D1F]"
                          : "bg-blue-50 text-[#0071E3] border-blue-200"
                      }`}
                    >
                      {activeThread.ai_paused ? (
                        <>
                          <UserCheck className="w-3.5 h-3.5 text-[#34C759]" />
                          <span>Отвечаете вы</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>ИИ отвечает</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              {activeThread.product_name && activeThread.source !== "support" && (
                <div className="px-4 py-2.5 bg-white/95 border-b border-[#E5E5EA] flex items-center justify-between gap-3 shrink-0">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {activeThread.product_image ? (
                      <img
                        src={activeThread.product_image}
                        alt={activeThread.product_name}
                        className="w-10 h-10 rounded-xl object-cover border border-[#E5E5EA] shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-xl bg-[#F5F5F7] flex items-center justify-center text-slate-400 shrink-0">
                        <Package className="w-4 h-4" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#0071E3]">
                        Вопрос по товару
                      </div>
                      <div className="text-xs font-bold text-[#1D1D1F] truncate">
                        {activeThread.product_name}
                        {activeThread.product_price > 0
                          ? ` · ${formatKZT(activeThread.product_price)}`
                          : ""}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setInvTitle(activeThread.product_name);
                      setInvAmount(
                        activeThread.product_price > 0
                          ? String(activeThread.product_price)
                          : ""
                      );
                      setInvoiceDrawerOpen(true);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-[#0071E3] hover:bg-[#0062C4] text-white text-[11px] font-bold shrink-0 transition"
                  >
                    + Счёт
                  </button>
                </div>
              )}

              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {messages.map((m) => {
                  const isClient = m.sender_role === "client";
                  const isAi = m.sender_role === "ai";
                  const isSupportMsg = m.sender_role === "support";

                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col ${
                        isClient || isSupportMsg ? "items-start" : "items-end"
                      }`}
                    >
                      <div
                        className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-[13.5px] leading-relaxed shadow-2xs space-y-2 ${
                          isClient
                            ? "bg-white border border-[#E5E5EA] text-[#1D1D1F] rounded-bl-sm"
                            : isSupportMsg
                            ? "bg-white border border-amber-200 text-[#1D1D1F] rounded-bl-sm"
                            : isAi
                            ? "bg-[#E8F3FF] border border-blue-200/80 text-[#0B3B6E] rounded-br-sm"
                            : "bg-[#1D1D1F] text-white rounded-br-sm"
                        }`}
                      >
                        {((isAi && effectiveAiEnabled) || isSupportMsg) && (
                          <div className="text-[10px] font-bold uppercase tracking-wider opacity-75">
                            {isSupportMsg ? "Поддержка TIYIN OS" : "✨ TIYIN AI"}
                          </div>
                        )}

                        {m.product_name && (
                          <div className="flex items-center gap-2 p-2 rounded-xl bg-slate-100/90 text-[#1D1D1F] text-xs">
                            {m.product_image ? (
                              <img
                                src={m.product_image}
                                alt={m.product_name}
                                className="w-8 h-8 rounded-lg object-cover shrink-0"
                              />
                            ) : (
                              <Package className="w-4 h-4 text-slate-500 shrink-0" />
                            )}
                            <div className="min-w-0">
                              <div className="font-bold truncate">{m.product_name}</div>
                              {m.product_price > 0 && (
                                <div className="text-[11px] text-slate-600">
                                  {formatKZT(m.product_price)}
                                </div>
                              )}
                            </div>
                          </div>
                        )}

                        {m.invoice_code ? (
                          <div className="rounded-xl bg-white text-[#1D1D1F] p-3 space-y-2 border border-slate-200">
                            <div className="flex items-center justify-between text-[10px] font-bold text-[#86868B]">
                              <span>СЧЁТ {m.invoice_code}</span>
                              <span className="text-emerald-600">Оплата онлайн</span>
                            </div>
                            <div className="text-xs font-bold">{m.invoice_title}</div>
                            <div className="text-base font-extrabold">
                              {formatKZT(m.invoice_amount)}
                            </div>
                            <a
                              href={`/pay/${encodeURIComponent(m.invoice_code)}`}
                              target="_blank"
                              rel="noreferrer"
                              className="w-full py-2 px-3 rounded-lg bg-[#0071E3] text-white text-xs font-bold flex items-center justify-center gap-1"
                            >
                              <span>Открыть страницу оплаты</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                        ) : (
                          <div className="whitespace-pre-line">{m.body}</div>
                        )}
                      </div>

                      <span className="text-[10px] text-[#86868B] mt-1 px-1">
                        {formatShortTime(m.created_at)}
                      </span>
                    </div>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>

              {invoiceDrawerOpen && activeThread.source !== "support" && (
                <form
                  onSubmit={handleSendInChatInvoice}
                  className="p-3 bg-blue-50/90 border-t border-blue-200 space-y-2 shrink-0"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#1D1D1F] flex items-center gap-1.5">
                      <Receipt className="w-3.5 h-3.5 text-[#0071E3]" />
                      <span>Выставить счёт прямо в чат</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setInvoiceDrawerOpen(false)}
                      className="text-slate-500 hover:text-neutral-900"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-[1fr_110px_auto] gap-1.5">
                    <input
                      type="text"
                      value={invTitle}
                      onChange={(e) => setInvTitle(e.target.value)}
                      placeholder="Товар или услуга"
                      className="px-3 py-2 rounded-xl bg-white border border-blue-200 text-xs font-medium focus:outline-none"
                      required
                    />
                    <input
                      type="number"
                      min={100}
                      value={invAmount}
                      onChange={(e) => setInvAmount(e.target.value)}
                      placeholder="Сумма ₸"
                      className="px-3 py-2 rounded-xl bg-white border border-blue-200 text-xs font-bold focus:outline-none"
                      required
                    />
                    <button
                      type="submit"
                      disabled={sendingInvoice}
                      className="px-3.5 py-2 rounded-xl bg-[#0071E3] text-white text-xs font-bold shrink-0"
                    >
                      {sendingInvoice ? "..." : "Отправить"}
                    </button>
                  </div>
                </form>
              )}

              <form
                onSubmit={handleSendReply}
                className="p-3 bg-white border-t border-[#E5E5EA] flex items-center gap-2 shrink-0"
              >
                {activeThread.source !== "support" && (
                  <button
                    type="button"
                    onClick={() => setInvoiceDrawerOpen((prev) => !prev)}
                    title="Выставить счёт на оплату в чат"
                    className="px-3 py-2.5 rounded-xl bg-[#F5F5F7] hover:bg-[#EBEBF0] text-[#1D1D1F] text-xs font-bold inline-flex items-center gap-1 shrink-0 transition"
                  >
                    <Receipt className="w-4 h-4 text-[#0071E3]" />
                    <span className="hidden sm:inline">Счёт</span>
                  </button>
                )}

                <input
                  type="text"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={
                    activeThread.source === "support"
                      ? "Напишите вопрос в поддержку TIYIN..."
                      : "Написать ответ клиенту..."
                  }
                  className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#F5F5F7] text-sm text-[#1D1D1F] placeholder:text-[#86868B] focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#0071E3]/30"
                />

                <button
                  type="submit"
                  disabled={sending || !replyText.trim()}
                  className="w-10 h-10 rounded-xl bg-[#1D1D1F] hover:bg-[#2C2C2E] disabled:opacity-40 text-white flex items-center justify-center shrink-0 transition"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
