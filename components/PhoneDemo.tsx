"use client";

import React, { useState } from "react";
import {
  MapPin,
  Clock,
  MessageCircle,
  Send,
  ShoppingBag,
  Sparkles,
  Plus,
  Minus,
  Truck,
  Store,
} from "lucide-react";
import { TiyinLogo } from "@/components/ui/TiyinLogo";

const DEMO_ITEMS = [
  {
    id: 1,
    name: "Букет «Нежность»",
    desc: "Пионовидные розы, эвкалипт",
    price: 18500,
    badge: "Хит",
    tint: "bg-[#FCE7F3] text-[#BE185D]",
  },
  {
    id: 2,
    name: "Подарочный бокс Ameli",
    desc: "Свеча ручной работы, сладости",
    price: 12000,
    badge: null,
    tint: "bg-[#FEF3C7] text-[#B45309]",
  },
  {
    id: 3,
    name: "Шляпная коробка Luxe",
    desc: "Сезонные цветы · 45 мин",
    price: 24000,
    badge: "-10%",
    tint: "bg-[#E8F3FF] text-[#0B6FD6]",
  },
];

export function PhoneDemo() {
  const [mode, setMode] = useState<"delivery" | "pickup">("delivery");
  const [cart, setCart] = useState<Record<number, number>>({ 1: 1 });

  const updateQty = (id: number, delta: number) => {
    setCart((prev) => {
      const next = Math.max(0, (prev[id] || 0) + delta);
      const copy = { ...prev };
      if (next === 0) delete copy[id];
      else copy[id] = next;
      return copy;
    });
  };

  const totalCount = Object.values(cart).reduce((sum, n) => sum + n, 0);
  const totalSum = DEMO_ITEMS.reduce(
    (sum, item) => sum + item.price * (cart[item.id] || 0),
    0
  );

  return (
    <div className="w-full max-w-[336px] mx-auto flex flex-col items-center">
      {/* Smartphone Frame */}
      <div className="w-full rounded-[2.7rem] bg-[#08090D] p-[10px] shadow-[0_28px_64px_-16px_rgba(8,9,13,0.32)] ring-1 ring-white/10">
        {/* Screen */}
        <div className="relative bg-[#F7F8FA] rounded-[2.15rem] overflow-hidden border border-black/10">
          {/* Top Notch / Status bar */}
          <div className="bg-white px-5 pt-2.5 pb-2 flex items-center justify-between text-[10px] font-bold text-[#08090D]">
            <span>09:41</span>
            <div className="w-16 h-4 rounded-full bg-[#08090D]" />
            <span className="text-[9px] text-[#858B98]">tiyin.kz</span>
          </div>

          {/* Storefront Mini Top Brand Strip */}
          <div className="bg-white border-b border-[#F1F3F6] px-4 py-2 flex items-center justify-between">
            <TiyinLogo size="sm" className="scale-[0.82] origin-left" />
            <span className="inline-flex items-center gap-1 text-[10px] text-[#027A48] font-bold bg-[#ECFDF3] px-2.5 py-0.5 rounded-full">
              <span className="w-1.5 h-1.5 rounded-full bg-[#12B76A]" />
              Открыто
            </span>
          </div>

          {/* Business Header inside Phone */}
          <div className="bg-white px-4 pt-3 pb-3.5 border-b border-[#E9ECF1]/80 space-y-2.5">
            <div>
              <div className="text-[16px] font-extrabold text-[#08090D] tracking-[-0.02em] leading-tight">
                Ameli Shop
              </div>
              <div className="text-[11px] text-[#858B98] font-medium mt-0.5">
                Авторские букеты и подарки
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5 text-[10px] text-[#4E5564] font-medium">
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3 h-3 text-[#168BFF]" />
                Алматы, Достык 42
              </span>
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3 h-3 text-[#858B98]" />
                09:00 – 22:00
              </span>
            </div>

            {/* Wolt-style Segmented Control */}
            <div className="relative grid grid-cols-2 rounded-[14px] bg-[#F1F3F6] p-1">
              <div
                className="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-[10px] bg-white shadow-tiyin-card transition-transform duration-300 ease-spring"
                style={{
                  transform:
                    mode === "delivery" ? "translateX(0%)" : "translateX(100%)",
                }}
              />
              <button
                type="button"
                onClick={() => setMode("delivery")}
                className={`relative z-10 py-1.5 text-center rounded-[10px] transition-colors ${
                  mode === "delivery" ? "text-[#08090D]" : "text-[#858B98]"
                }`}
              >
                <div className="inline-flex items-center gap-1 text-[11px] font-bold">
                  <Truck className="w-3 h-3" />
                  Доставка
                </div>
                <div className="text-[9px] font-semibold text-[#168BFF]">
                  25–35 мин
                </div>
              </button>
              <button
                type="button"
                onClick={() => setMode("pickup")}
                className={`relative z-10 py-1.5 text-center rounded-[10px] transition-colors ${
                  mode === "pickup" ? "text-[#08090D]" : "text-[#858B98]"
                }`}
              >
                <div className="inline-flex items-center gap-1 text-[11px] font-bold">
                  <Store className="w-3 h-3" />
                  Самовывоз
                </div>
                <div className="text-[9px] font-semibold text-[#858B98]">
                  15 мин
                </div>
              </button>
            </div>
          </div>

          {/* Catalog Cards inside Phone */}
          <div className="p-3 space-y-2">
            <div className="flex gap-1.5 text-[10px] font-bold">
              <span className="px-2.5 py-1 rounded-full bg-[#08090D] text-white">
                Все
              </span>
              <span className="px-2.5 py-1 rounded-full bg-[#E8F3FF] text-[#0B6FD6]">
                Букеты
              </span>
              <span className="px-2.5 py-1 rounded-full bg-white border border-[#E9ECF1] text-[#4E5564]">
                Боксы
              </span>
            </div>

            {DEMO_ITEMS.map((item) => {
              const qty = cart[item.id] || 0;
              return (
                <div
                  key={item.id}
                  className="bg-white rounded-[16px] p-2.5 border border-[#E9ECF1]/80 shadow-tiyin-card flex items-center justify-between gap-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[12px] font-bold text-[#08090D] truncate">
                        {item.name}
                      </span>
                      {item.badge && (
                        <span
                          className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold shrink-0 ${item.tint}`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-[#858B98] truncate mt-0.5">
                      {item.desc}
                    </div>
                    <div className="text-[12px] font-extrabold text-[#08090D] mt-1 tiyin-price">
                      {item.price.toLocaleString("ru-RU")} ₸
                    </div>
                  </div>

                  {qty > 0 ? (
                    <div className="flex items-center gap-1.5 rounded-full bg-[#E8F3FF] p-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateQty(item.id, -1)}
                        className="w-6 h-6 rounded-full bg-white text-[#08090D] flex items-center justify-center shadow-sm tiyin-press"
                        aria-label="Уменьшить"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="text-[11px] font-bold text-[#0B6FD6] min-w-[12px] text-center tiyin-price">
                        {qty}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateQty(item.id, 1)}
                        className="w-6 h-6 rounded-full bg-[#168BFF] text-white flex items-center justify-center shadow-sm tiyin-press"
                        aria-label="Увеличить"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => updateQty(item.id, 1)}
                      className="shrink-0 w-7 h-7 rounded-full bg-[#E8F3FF] text-[#168BFF] hover:bg-[#D7EBFF] flex items-center justify-center tiyin-press"
                      aria-label="Добавить"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Bottom Floating Bar inside Phone */}
          <div className="px-3 pb-3.5 pt-1 flex items-center gap-2">
            <div className="flex-1 bg-[#08090D] text-white rounded-full px-3.5 py-2.5 flex items-center justify-between text-[11px] font-bold shadow-tiyin-float">
              <span className="inline-flex items-center gap-1.5">
                <ShoppingBag className="w-3.5 h-3.5 text-[#168BFF]" />
                Заказ ({totalCount})
              </span>
              <span className="tiyin-price">
                {totalSum.toLocaleString("ru-RU")} ₸
              </span>
            </div>
            <div className="bg-[#168BFF] text-white rounded-full px-3 py-2.5 inline-flex items-center gap-1 text-[11px] font-bold shadow-tiyin-blue">
              <Sparkles className="w-3.5 h-3.5" />
              <span>AI</span>
            </div>
          </div>
        </div>
      </div>

      {/* Neat Support & Subscription Links Below Phone */}
      <div className="w-full mt-5 bg-white border border-[#E9ECF1] rounded-[22px] p-4 shadow-tiyin-card text-center">
        <p className="text-xs font-bold text-[#08090D] tracking-tight">
          Поддержка и подключение бизнеса
        </p>
        <p className="text-[11px] text-[#858B98] mt-0.5 mb-3">
          По всем вопросам работы TIYIN OS и подписке
        </p>
        <div className="grid grid-cols-2 gap-2.5">
          <a
            href="https://wa.me/77067218599"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-[14px] bg-[#ECFDF3] hover:bg-[#D1FADF] text-[#027A48] text-xs font-bold tiyin-press"
          >
            <MessageCircle className="w-4 h-4 text-[#12B76A] shrink-0" />
            <span>WhatsApp</span>
          </a>
          <a
            href="https://t.me/tiyinkz"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-[14px] bg-[#E8F3FF] hover:bg-[#D7EBFF] text-[#0B6FD6] text-xs font-bold tiyin-press"
          >
            <Send className="w-4 h-4 text-[#168BFF] shrink-0" />
            <span>Telegram</span>
          </a>
        </div>
      </div>
    </div>
  );
}
