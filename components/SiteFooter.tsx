"use client";

import Link from "next/link";
import { ShieldCheck, Phone, Mail, Send, MapPin, Clock, Check, Sparkles, Zap } from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { TIYIN_LEGAL_REQUISITES } from "@/lib/legalDocs";
import { AI_AUTOPILOT_MONTHLY_PRICE } from "@/lib/subscriptionPlans";
import {
  SAAS_BASE_MONTHLY_PRICE,
  SAAS_BASE_TRIAL_MONTHS,
  SAAS_PRO_MONTHLY_PRICE,
} from "@/lib/proPlan";
import { formatKZT } from "@/lib/format";

interface SiteFooterProps {
  showPricingSection?: boolean;
}

export function SiteFooter({ showPricingSection = true }: SiteFooterProps) {
  const r = TIYIN_LEGAL_REQUISITES;

  return (
    <div className="w-full">
      {showPricingSection && (
        <section
          id="pricing"
          className="max-w-5xl mx-auto px-4 py-12 sm:py-16 space-y-8"
        >
          <div className="text-center max-w-2xl mx-auto space-y-2.5">
            <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#ECFDF3] text-[#027A48] text-xs font-bold">
              <ShieldCheck className="w-3.5 h-3.5 text-[#12B76A]" />
              <span>Чистый SaaS · 0% комиссии с ваших продаж</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-[#08090D] tracking-[-0.025em]">
              Тарифы платформы TIYIN OS
            </h2>
            <p className="text-sm text-[#858B98] leading-relaxed font-medium">
              Облачная операционная система для бизнеса в Казахстане: витрина, PWA-приложение,
              Telegram Mini App, прямые API-интеграции с банками и Яндекс Доставкой, ИИ-ассистент 24/7.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-4">
            {/* Plan 1: Base 990 ₸ */}
            <div className="bg-white rounded-[24px] border border-[#E9ECF1] p-6 shadow-tiyin-card flex flex-col justify-between space-y-5">
              <div className="space-y-3">
                <div className="text-xs font-bold uppercase tracking-wider text-[#858B98]">
                  Базовый
                </div>
                <div>
                  <div className="text-3xl font-extrabold text-[#08090D] tiyin-price">
                    {formatKZT(SAAS_BASE_MONTHLY_PRICE)}
                    <span className="text-sm font-medium text-[#858B98]"> / мес</span>
                  </div>
                  <div className="text-xs font-bold text-[#027A48] mt-1">
                    Первые {SAAS_BASE_TRIAL_MONTHS} месяца — бесплатно (0 ₸)
                  </div>
                </div>
                <ul className="space-y-2.5 text-xs text-[#4E5564] pt-2">
                  <li className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-[#12B76A] shrink-0 mt-0.5" />
                    <span>Витрина tiyin.kz/ваш-бизнес, QR-код и PWA-приложение</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-[#12B76A] shrink-0 mt-0.5" />
                    <span>Каталог товаров/услуг, фото, видео-слайды и база клиентов</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-[#12B76A] shrink-0 mt-0.5" />
                    <span>Kaspi Pay по ссылке (с загрузкой чека) и заказы в Telegram</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-[#12B76A] shrink-0 mt-0.5" />
                    <span>Отображение условий доставки на витрине · 0% с продаж</span>
                  </li>
                </ul>
              </div>
              <Link
                href="/auth?mode=business&tab=register"
                className="w-full py-3.5 rounded-[14px] bg-[#F1F3F6] hover:bg-[#E6E9EF] text-[#08090D] text-xs font-bold text-center tiyin-press"
              >
                Попробовать 3 месяца бесплатно
              </Link>
            </div>

            {/* Plan 2: Business PRO 4 990 ₸ */}
            <div className="bg-white rounded-[24px] border-2 border-[#168BFF] p-6 shadow-tiyin-card-hover flex flex-col justify-between space-y-5 relative">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 text-xs font-bold uppercase tracking-wider text-[#168BFF]">
                    <Zap className="w-3.5 h-3.5" />
                    Бизнес PRO
                  </span>
                  <span className="px-2.5 py-1 rounded-full bg-[#E8F3FF] text-[#0B6FD6] text-[10px] font-bold">
                    Хит для доставки
                  </span>
                </div>
                <div>
                  <div className="text-3xl font-extrabold text-[#08090D] tiyin-price">
                    {formatKZT(SAAS_PRO_MONTHLY_PRICE)}
                    <span className="text-sm font-medium text-[#858B98]"> / мес</span>
                  </div>
                  <div className="text-xs font-bold text-[#027A48] mt-1">
                    1 месяц бесплатно при подключении или переходе
                  </div>
                </div>
                <ul className="space-y-2.5 text-xs text-[#4E5564] pt-2">
                  <li className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-[#168BFF] shrink-0 mt-0.5" />
                    <span>Всё из тарифа «Базовый»</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-[#168BFF] shrink-0 mt-0.5" />
                    <span>
                      <strong className="text-[#08090D]">API банков (Halyk ePay, Freedom Pay)</strong> — авто-оплата картами и Apple/Google Pay напрямую на ваш счёт
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-[#168BFF] shrink-0 mt-0.5" />
                    <span>
                      <strong className="text-[#08090D]">API Яндекс Доставки (свой токен)</strong> — вызов курьера в 1 клик из кабинета и Telegram
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-[#168BFF] shrink-0 mt-0.5" />
                    <span>Живой трекинг курьера на карте для клиента · 0% наценки</span>
                  </li>
                </ul>
              </div>
              <Link
                href="/auth?mode=business&tab=register"
                className="w-full py-3.5 rounded-[14px] bg-[#168BFF] hover:bg-[#0C79EB] text-white text-xs font-bold text-center tiyin-press shadow-tiyin-blue"
              >
                Включить PRO (1 мес. бесплатно)
              </Link>
            </div>

            {/* Plan 3: TIYIN AI */}
            <div className="bg-[#08090D] text-white rounded-[24px] border border-white/10 p-6 shadow-tiyin-float flex flex-col justify-between space-y-5">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 text-xs font-bold uppercase tracking-wider text-[#54ABFF]">
                    <Sparkles className="w-3.5 h-3.5" />
                    TIYIN AI
                  </span>
                  <span className="px-2.5 py-1 rounded-full bg-[#168BFF]/20 text-[#54ABFF] text-[10px] font-bold">
                    24/7
                  </span>
                </div>
                <div>
                  <div className="text-3xl font-extrabold tiyin-price">
                    {formatKZT(AI_AUTOPILOT_MONTHLY_PRICE)}
                    <span className="text-sm font-medium text-[#858B98]"> / мес</span>
                  </div>
                  <div className="text-xs text-[#858B98] mt-1">
                    Всё из «Бизнес PRO» + ИИ-продавец 24/7
                  </div>
                </div>
                <ul className="space-y-2.5 text-xs text-white/80 pt-2">
                  <li className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-[#168BFF] shrink-0 mt-0.5" />
                    <span>Все функции тарифа «Бизнес PRO» (API банков + Яндекс Доставка)</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-[#168BFF] shrink-0 mt-0.5" />
                    <span>ИИ-ассистент на витрине с маркировкой по Закону РК об ИИ</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-[#168BFF] shrink-0 mt-0.5" />
                    <span>Консультации по каталогу и авто-оформление заказов 24/7</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-[#168BFF] shrink-0 mt-0.5" />
                    <span>Подключение WhatsApp, Instagram и Telegram + пауза ИИ</span>
                  </li>
                </ul>
              </div>
              <Link
                href="/auth?mode=business&tab=register"
                className="w-full py-3.5 rounded-[14px] bg-white hover:bg-[#F1F3F6] text-[#08090D] text-xs font-bold text-center tiyin-press"
              >
                Подключить TIYIN AI
              </Link>
            </div>
          </div>
        </section>
      )}

      {/* OFFICIAL LEGAL FOOTER */}
      <footer className="bg-white border-t border-[#E9ECF1] text-[#4E5564]">
        <div className="max-w-5xl mx-auto px-4 py-10 space-y-8">
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-8 text-xs">
            <div className="space-y-3">
              <BrandLogo size="sm" />
              <p className="text-[#858B98] leading-relaxed">
                TIYIN OS — облачная SaaS-платформа для бизнеса в Казахстане: витрины,
                PWA-приложения, техническая API-интеграция банков и Яндекс Доставки, ИИ-ассистент.
              </p>
              <p className="text-[11px] text-[#858B98]/80 leading-relaxed">
                Платформа не является продавцом товаров, платёжной организацией или перевозчиком.
                Все расчёты за товары и доставку происходят напрямую между участниками.
              </p>
            </div>

            <div className="space-y-2.5">
              <div className="font-bold text-[#08090D] uppercase tracking-wider text-[11px]">
                О компании и реквизиты
              </div>
              <div className="space-y-1.5 text-[#4E5564]">
                <div className="font-semibold text-[#08090D]">{r.companyNameRu}</div>
                <div className="font-mono text-[11px]">ИИН/БИН: {r.iinBin}</div>
                <div className="flex items-start gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#858B98] shrink-0 mt-0.5" />
                  <span>{r.addressRu}</span>
                </div>
                <div className="flex items-start gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#858B98] shrink-0 mt-0.5" />
                  <span>Поддержка: {r.workingHours}</span>
                </div>
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="font-bold text-[#08090D] uppercase tracking-wider text-[11px]">
                Контакты и поддержка
              </div>
              <div className="space-y-2">
                <a
                  href={`tel:${r.phone.replace(/[^\d+]/g, "")}`}
                  className="flex items-center gap-2 hover:text-[#08090D] transition"
                >
                  <Phone className="w-3.5 h-3.5 text-[#858B98]" />
                  <span>{r.phone}</span>
                </a>
                <a
                  href={`mailto:${r.email}`}
                  className="flex items-center gap-2 hover:text-[#08090D] transition"
                >
                  <Mail className="w-3.5 h-3.5 text-[#858B98]" />
                  <span>{r.email}</span>
                </a>
                <a
                  href={r.telegramUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-2 hover:text-[#08090D] transition"
                >
                  <Send className="w-3.5 h-3.5 text-[#168BFF]" />
                  <span>Telegram: {r.telegram}</span>
                </a>
                <a
                  href={r.whatsappUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-2 hover:text-[#08090D] transition"
                >
                  <Phone className="w-3.5 h-3.5 text-[#12B76A]" />
                  <span>WhatsApp: {r.whatsapp}</span>
                </a>
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="font-bold text-[#08090D] uppercase tracking-wider text-[11px]">
                Правовые документы (РУС / ҚАЗ)
              </div>
              <div className="flex flex-col space-y-2">
                <Link href="/offer" className="hover:text-[#08090D] underline">
                  Оферта SaaS для бизнеса (B2B)
                </Link>
                <Link href="/terms" className="hover:text-[#08090D] underline">
                  Пользовательское соглашение (B2C)
                </Link>
                <Link href="/privacy" className="hover:text-[#08090D] underline">
                  Политика конфиденциальности (№ 94-V)
                </Link>
                <Link href="/auth?mode=business&tab=register" className="hover:text-[#168BFF] font-semibold">
                  Регистрация бизнеса →
                </Link>
              </div>
            </div>
          </div>

          <div className="pt-6 border-t border-[#F1F3F6] flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-[11px] text-[#858B98]">
            <div>
              © {new Date().getFullYear()} TIYIN OS ({r.companyNameRu}). Все права защищены.
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-1 rounded-full bg-[#F7F8FA] border border-[#E9ECF1] font-bold text-[#4E5564]">
                VISA
              </span>
              <span className="px-2.5 py-1 rounded-full bg-[#F7F8FA] border border-[#E9ECF1] font-bold text-[#4E5564]">
                Mastercard
              </span>
              <span className="px-2.5 py-1 rounded-full bg-[#ECFDF3] border border-[#D1FADF] font-bold text-[#00805F]">
                Halyk ePay
              </span>
              <span className="px-2.5 py-1 rounded-full bg-[#ECFDF3] border border-[#D1FADF] font-bold text-[#00B140]">
                Freedom Pay
              </span>
              <span className="px-2.5 py-1 rounded-full bg-[#FEF3F2] border border-[#FEE4E2] font-bold text-[#F14635]">
                Kaspi Pay
              </span>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
