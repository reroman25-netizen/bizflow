"use client";

import React, { useState } from "react";
import {
  ShoppingBag,
  Sparkles,
  Truck,
  Store,
  ChevronRight,
  Plus,
  Minus,
  Check,
  CreditCard,
  QrCode,
} from "lucide-react";
import {
  TiyinLogo,
  Button,
  Card,
  Badge,
  SegmentedControl,
  BottomSheet,
  Toast,
} from "@/components/ui";

const PALETTE = [
  { name: "TIYIN Ink", hex: "#08090D", text: "text-white" },
  { name: "Electric Blue", hex: "#168BFF", text: "text-white" },
  { name: "Soft Blue", hex: "#E8F3FF", text: "text-[#0B6FD6]" },
  { name: "Canvas BG", hex: "#F7F8FA", text: "text-[#08090D]" },
  { name: "Muted Gray", hex: "#858B98", text: "text-white" },
];

export default function DesignSystemPage() {
  const [deliveryMode, setDeliveryMode] = useState<"delivery" | "pickup">(
    "delivery"
  );
  const [qty, setQty] = useState<number>(1);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const copyHex = (hex: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(hex).catch(() => {});
    }
    setToastMsg(`Цвет ${hex} скопирован`);
  };

  return (
    <main className="min-h-screen bg-[#F7F8FA] pb-28">
      {/* Шапка */}
      <header className="sticky top-0 z-30 border-b border-[#E9ECF1]/80 tiyin-glass">
        <div className="mx-auto flex max-w-[480px] items-center justify-between px-4 py-3.5">
          <TiyinLogo size="sm" />
          <Badge tone="blue" dot>
            Design System v1.0
          </Badge>
        </div>
      </header>

      <div className="mx-auto max-w-[480px] space-y-6 px-4 pt-5">
        {/* 1. Логотипы */}
        <section className="space-y-3">
          <h2 className="text-[13px] font-bold uppercase tracking-[0.08em] text-[#858B98]">
            01. Бренд и логотип
          </h2>
          <div className="grid grid-cols-1 gap-3">
            <Card className="flex items-center justify-between">
              <TiyinLogo size="md" subtitle />
              <TiyinLogo variant="app-icon" size="sm" />
            </Card>
            <Card tone="dark" className="flex items-center justify-between">
              <TiyinLogo theme="dark" size="md" subtitle />
              <Badge tone="blue">PRO</Badge>
            </Card>
          </div>
        </section>

        {/* 2. Палитра */}
        <section className="space-y-3">
          <h2 className="text-[13px] font-bold uppercase tracking-[0.08em] text-[#858B98]">
            02. Цвета (нажми, чтобы скопировать)
          </h2>
          <div className="grid grid-cols-5 gap-2">
            {PALETTE.map((c) => (
              <button
                key={c.hex}
                type="button"
                onClick={() => copyHex(c.hex)}
                className="group flex flex-col items-center gap-1.5 tiyin-press"
              >
                <span
                  className="flex h-14 w-full items-end justify-center rounded-[16px] border border-black/5 p-1.5 shadow-tiyin-card"
                  style={{ backgroundColor: c.hex }}
                >
                  <span className={`text-[9px] font-bold ${c.text}`}>
                    {c.hex}
                  </span>
                </span>
                <span className="text-[11px] font-medium text-[#4E5564] leading-tight text-center">
                  {c.name}
                </span>
              </button>
            ))}
          </div>
        </section>

        {/* 3. Переключатель Wolt-стиля */}
        <section className="space-y-3">
          <h2 className="text-[13px] font-bold uppercase tracking-[0.08em] text-[#858B98]">
            03. Переключатель (Доставка / Самовывоз)
          </h2>
          <Card padding="sm">
            <SegmentedControl
              value={deliveryMode}
              onChange={setDeliveryMode}
              options={[
                {
                  value: "delivery",
                  label: "Доставка",
                  subtitle: "20–30 мин",
                  icon: <Truck className="h-4 w-4" />,
                },
                {
                  value: "pickup",
                  label: "Самовывоз",
                  subtitle: "10–15 мин",
                  icon: <Store className="h-4 w-4" />,
                },
              ]}
            />
          </Card>
        </section>

        {/* 4. Кнопки и состояния */}
        <section className="space-y-3">
          <h2 className="text-[13px] font-bold uppercase tracking-[0.08em] text-[#858B98]">
            04. Кнопки и бейджи
          </h2>
          <Card className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <Badge tone="blue">0 ₸ доставка</Badge>
              <Badge tone="success" dot>
                Открыт
              </Badge>
              <Badge tone="warning">Готовится</Badge>
              <Badge tone="danger">-20%</Badge>
              <Badge tone="dark">TIYIN AI</Badge>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <Button
                variant="primary"
                leftIcon={<ShoppingBag className="h-4 w-4" />}
                onClick={() => setSheetOpen(true)}
              >
                Открыть шторку
              </Button>
              <Button
                variant="dark"
                leftIcon={<Sparkles className="h-4 w-4 text-[#168BFF]" />}
                onClick={() => setToastMsg("Применено 1 предложение")}
              >
                Показать тост
              </Button>
              <Button variant="soft" size="sm">
                Посмотреть все
              </Button>
              <Button variant="secondary" size="sm">
                Настройки
              </Button>
            </div>
          </Card>
        </section>

        {/* 5. Пример карточки товара + настроек кабинета */}
        <section className="space-y-3">
          <h2 className="text-[13px] font-bold uppercase tracking-[0.08em] text-[#858B98]">
            05. Живые блоки для Витрины и Кабинета
          </h2>

          {/* Карточка товара */}
          <Card className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-[16px] bg-[#E8F3FF] text-[#168BFF] font-bold text-[13px]">
                ФОТО
              </div>
              <div>
                <Badge tone="success" className="mb-1">
                  Хит продаж
                </Badge>
                <div className="text-[15px] font-bold text-[#08090D]">
                  Фильтр масляный SB269
                </div>
                <div className="mt-0.5 text-[16px] font-extrabold text-[#08090D] tiyin-price">
                  2 000 ₸
                </div>
              </div>
            </div>

            {qty === 0 ? (
              <Button
                variant="soft"
                size="icon"
                aria-label="Добавить"
                onClick={() => setQty(1)}
              >
                <Plus className="h-5 w-5" />
              </Button>
            ) : (
              <div className="flex items-center gap-2 rounded-full bg-[#E8F3FF] p-1">
                <button
                  type="button"
                  onClick={() => setQty((q) => Math.max(0, q - 1))}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#08090D] shadow-sm tiyin-press"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="min-w-[18px] text-center text-[14px] font-bold text-[#0B6FD6] tiyin-price">
                  {qty}
                </span>
                <button
                  type="button"
                  onClick={() => setQty((q) => q + 1)}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-[#168BFF] text-white shadow-sm tiyin-press"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            )}
          </Card>

          {/* Строки настроек кабинета */}
          <Card padding="none" className="divide-y divide-[#F1F3F6] overflow-hidden">
            <button
              type="button"
              onClick={() => setSheetOpen(true)}
              className="flex w-full items-center gap-3.5 px-4 py-3.5 text-left transition-colors hover:bg-[#F7F8FA]"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-[#E8F3FF] text-[#168BFF]">
                <CreditCard className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[15px] font-semibold text-[#08090D]">
                  Подключение оплаты (Kaspi / Halyk)
                </div>
                <div className="text-[13px] text-[#858B98]">
                  Авто-оплата и мгновенные чеки
                </div>
              </div>
              <ChevronRight className="h-5 w-5 text-[#858B98]" />
            </button>

            <button
              type="button"
              onClick={() => setToastMsg("Ссылка /maksoil скопирована")}
              className="flex w-full items-center gap-3.5 px-4 py-3.5 text-left transition-colors hover:bg-[#F7F8FA]"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-[#08090D] text-white">
                <QrCode className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[15px] font-semibold text-[#08090D]">
                  Ссылка и QR-код витрины
                </div>
                <div className="text-[13px] text-[#858B98]">
                  tiyin.kz/maksoil
                </div>
              </div>
              <ChevronRight className="h-5 w-5 text-[#858B98]" />
            </button>
          </Card>
        </section>
      </div>

      {/* Выезжающая шторка */}
      <BottomSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Оформление заказа"
        subtitle="Пример выезжающей шторки TIYIN OS"
      >
        <div className="space-y-4 pb-2">
          <div className="flex items-center justify-between rounded-[16px] bg-[#F7F8FA] p-3.5">
            <span className="text-[14px] text-[#4E5564]">Итого к оплате</span>
            <span className="text-[18px] font-extrabold text-[#08090D] tiyin-price">
              {(qty * 2000).toLocaleString("ru-RU")} ₸
            </span>
          </div>
          <Button
            variant="primary"
            size="lg"
            fullWidth
            leftIcon={<Check className="h-5 w-5" />}
            onClick={() => {
              setSheetOpen(false);
              setToastMsg("Оплата через Kaspi Pay подтверждена");
            }}
          >
            Оплатить через Kaspi Pay
          </Button>
        </div>
      </BottomSheet>

      <Toast
        open={Boolean(toastMsg)}
        message={toastMsg || ""}
        tone="blue"
        onClose={() => setToastMsg(null)}
      />
    </main>
  );
}
