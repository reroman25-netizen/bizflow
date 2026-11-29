"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import {
  Search,
  Store,
  Building2,
  User,
  LogOut,
  Shield,
  ArrowRight,
  MapPin,
  ChevronDown,
  Check,
  AlertTriangle,
  Sparkles,
} from "lucide-react";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabaseClient";
import { Business, Profile } from "@/lib/types";
import { KZ_CITIES, ALL_CITIES_LABEL } from "@/lib/cities";
import { BrandLogo } from "@/components/BrandLogo";
import { PhoneDemo } from "@/components/PhoneDemo";
import { SiteFooter } from "@/components/SiteFooter";

const CITY_STORAGE_KEY = "tiyin_space_city";

export default function HomePage() {
  const [query, setQuery] = useState("");
  const [selectedCity, setSelectedCity] = useState<string>(ALL_CITIES_LABEL);
  const [cityMenuOpen, setCityMenuOpen] = useState(false);
  const cityDropdownRef = useRef<HTMLDivElement>(null);

  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);

  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = window.localStorage.getItem(CITY_STORAGE_KEY);
    if (saved) setSelectedCity(saved);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        cityDropdownRef.current &&
        !cityDropdownRef.current.contains(e.target as Node)
      ) {
        setCityMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const supabase = getSupabaseClient();

    const loadSession = async () => {
      const { data } = await supabase.auth.getSession();
      const user = data.session?.user;
      if (user) {
        setUserEmail(user.email || null);
        const { data: prof } = await supabase
          .from("profiles")
          .select("*")
          .eq("id", user.id)
          .maybeSingle();
        if (prof) {
          setProfile(prof as Profile);
          if (prof.role === "admin") setIsAdmin(true);
        }
        if (data.session?.access_token) {
          const res = await fetch("/api/admin/check", {
            headers: { Authorization: `Bearer ${data.session.access_token}` },
          });
          if (res.ok) {
            const json = await res.json();
            if (json.isAdmin) setIsAdmin(true);
          }
        }
      }
    };

    loadSession();
  }, []);

  const handleSelectCity = (city: string) => {
    setSelectedCity(city);
    setCityMenuOpen(false);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(CITY_STORAGE_KEY, city);
    }
  };

  // Живой поиск по названию, категории, слогану и описанию с учетом города
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setBusinesses([]);
      setHasSearched(false);
      return;
    }

    const timer = setTimeout(async () => {
      setSearching(true);
      const supabase = getSupabaseClient();
      const safe = trimmed.replace(/[%_,]/g, "");

      let req = supabase
        .from("businesses")
        .select("*")
        .eq("is_active", true)
        .or(
          `name.ilike.%${safe}%,slug.ilike.%${safe}%,category.ilike.%${safe}%,tagline.ilike.%${safe}%,services_description.ilike.%${safe}%`
        )
        .limit(12);

      if (selectedCity !== ALL_CITIES_LABEL) {
        req = req.eq("city", selectedCity);
      }

      const { data } = await req;
      setBusinesses((data as Business[]) || []);
      setHasSearched(true);
      setSearching(false);
    }, 220);

    return () => clearTimeout(timer);
  }, [query, selectedCity]);

  const handleSignOut = async () => {
    const supabase = getSupabaseClient();
    await supabase.auth.signOut();
    setUserEmail(null);
    setProfile(null);
    setIsAdmin(false);
  };

  const cityOptions = [ALL_CITIES_LABEL, ...KZ_CITIES];

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F8FA] text-[#08090D]">
      {/* Header */}
      <header className="tiyin-glass border-b border-[#E9ECF1]/80 sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between gap-2">
          <Link href="/" className="shrink-0 tiyin-press">
            <BrandLogo />
          </Link>

          <div className="flex items-center gap-2">
            <a
              href="#pricing"
              className="hidden md:inline-flex items-center px-3.5 py-2 rounded-full text-[#4E5564] hover:text-[#08090D] hover:bg-[#F1F3F6] text-sm font-semibold transition"
            >
              Тарифы
            </a>
            {isAdmin && (
              <Link
                href="/admin"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-purple-600 text-white text-xs sm:text-sm font-semibold hover:bg-purple-700 tiyin-press shadow-sm"
              >
                <Shield className="w-4 h-4" />
                <span className="hidden sm:inline">Админка</span>
              </Link>
            )}

            {userEmail ? (
              <>
                {(profile?.role === "business" || isAdmin) && (
                  <Link
                    href="/dashboard"
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-[#08090D] text-white text-xs sm:text-sm font-semibold hover:bg-[#1A1C24] tiyin-press shadow-tiyin-card"
                  >
                    <Building2 className="w-4 h-4 text-[#168BFF]" />
                    <span className="hidden sm:inline">Мой кабинет</span>
                    <span className="sm:hidden">Кабинет</span>
                  </Link>
                )}
                <button
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-full border border-[#E9ECF1] bg-white text-[#4E5564] text-xs sm:text-sm font-medium hover:bg-[#F1F3F6] tiyin-press"
                  title={`Выйти (${userEmail})`}
                >
                  <LogOut className="w-4 h-4" />
                  <span className="hidden sm:inline">Выйти</span>
                </button>
              </>
            ) : (
              <>
                <Link
                  href="/auth?mode=client"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-full bg-[#F1F3F6] text-[#08090D] hover:bg-[#E6E9EF] text-xs sm:text-sm font-semibold tiyin-press"
                >
                  <User className="w-4 h-4 text-[#4E5564]" />
                  <span className="hidden sm:inline">Вход клиента</span>
                  <span className="sm:hidden">Вход</span>
                </Link>
                <Link
                  href="/auth?mode=business"
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-[#168BFF] text-white text-xs sm:text-sm font-semibold hover:bg-[#0C79EB] tiyin-press shadow-tiyin-blue"
                >
                  <Building2 className="w-4 h-4" />
                  <span className="hidden sm:inline">Для бизнеса</span>
                  <span className="sm:hidden">Бизнесу</span>
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {!isSupabaseConfigured && (
        <div className="bg-[#FFFAEB] border-b border-amber-200 px-4 py-3">
          <div className="max-w-4xl mx-auto flex items-center gap-2 text-xs sm:text-sm text-[#B54708]">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              Добавьте ключи Supabase в настройках Vercel для работы поиска и кабинетов.
            </span>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-8 sm:py-14 lg:py-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
          {/* LEFT COLUMN */}
          <div className="lg:col-span-7 lg:pt-6">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#E8F3FF] text-[#0B6FD6] text-xs font-bold mb-5">
              <Sparkles className="w-3.5 h-3.5 text-[#168BFF]" />
              <span>TIYIN OS · Экосистема для бизнеса и клиентов</span>
            </div>

            <h1 className="text-[30px] sm:text-4xl lg:text-[48px] font-extrabold text-[#08090D] tracking-[-0.03em] leading-[1.12]">
              Прямой доступ к компаниям и сервисам
            </h1>

            <p className="mt-4 text-sm sm:text-base text-[#858B98] leading-relaxed max-w-xl font-medium">
              Введите название сервиса, кафе, клиники или короткий код — и сразу
              переходите на их витрину, каталог и чат без регистрации.
            </p>

            {/* Unified City + Search Control */}
            <div className="mt-7 relative" ref={cityDropdownRef}>
              <div className="flex flex-col sm:flex-row bg-white rounded-[20px] border border-[#E9ECF1] shadow-tiyin-card focus-within:border-[#168BFF] focus-within:ring-4 focus-within:ring-[#168BFF]/15 transition-all">
                <button
                  type="button"
                  onClick={() => setCityMenuOpen((prev) => !prev)}
                  className="flex items-center justify-between sm:justify-start gap-2 px-4 py-3.5 sm:py-4 border-b sm:border-b-0 sm:border-r border-[#F1F3F6] text-sm font-semibold text-[#08090D] hover:bg-[#F7F8FA] rounded-t-[20px] sm:rounded-tr-none sm:rounded-l-[20px] transition shrink-0 sm:min-w-[172px]"
                >
                  <span className="inline-flex items-center gap-2 truncate">
                    <span className="w-7 h-7 rounded-full bg-[#E8F3FF] text-[#168BFF] flex items-center justify-center shrink-0">
                      <MapPin className="w-3.5 h-3.5" />
                    </span>
                    <span className="truncate">{selectedCity}</span>
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-[#858B98] shrink-0 transition-transform duration-200 ${
                      cityMenuOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>

                <div className="relative flex-1 flex items-center">
                  <Search className="w-5 h-5 text-[#858B98] absolute left-4 pointer-events-none" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Например: Ameli Shop"
                    className="w-full pl-11 pr-4 py-3.5 sm:py-4 bg-transparent text-base font-medium text-[#08090D] placeholder:text-[#858B98]/80 focus:outline-none rounded-b-[20px] sm:rounded-bl-none sm:rounded-r-[20px]"
                  />
                </div>
              </div>

              {cityMenuOpen && (
                <div className="absolute left-0 top-full mt-2 w-full sm:w-64 bg-white rounded-[20px] border border-[#E9ECF1] shadow-tiyin-float z-40 overflow-hidden animate-tiyin-fade-in">
                  <div className="px-4 py-2.5 border-b border-[#F1F3F6] text-[11px] font-bold uppercase tracking-wider text-[#858B98]">
                    Выберите город Казахстана
                  </div>
                  <div className="max-h-60 overflow-y-auto py-1.5 px-1.5 space-y-0.5">
                    {cityOptions.map((city) => {
                      const active = selectedCity === city;
                      return (
                        <button
                          key={city}
                          type="button"
                          onClick={() => handleSelectCity(city)}
                          className={`w-full flex items-center justify-between px-3 py-2.5 rounded-[12px] text-sm font-medium transition ${
                            active
                              ? "bg-[#E8F3FF] text-[#0B6FD6] font-semibold"
                              : "text-[#08090D] hover:bg-[#F7F8FA]"
                          }`}
                        >
                          <span>{city}</span>
                          {active && <Check className="w-4 h-4 text-[#168BFF]" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Live Search Results */}
            <div className="mt-5">
              {searching && (
                <div className="py-5 text-sm font-medium text-[#858B98]">
                  Ищем компании...
                </div>
              )}

              {!searching && hasSearched && businesses.length === 0 && (
                <div className="bg-white border border-[#E9ECF1] rounded-[20px] p-5 text-sm text-[#858B98] shadow-tiyin-card">
                  По запросу «<strong className="text-[#08090D]">{query}</strong>»
                  {selectedCity !== ALL_CITIES_LABEL ? ` в г. ${selectedCity}` : ""}{" "}
                  компаний пока не найдено.
                  {selectedCity !== ALL_CITIES_LABEL && (
                    <button
                      type="button"
                      onClick={() => handleSelectCity(ALL_CITIES_LABEL)}
                      className="block mt-2.5 text-xs font-bold text-[#168BFF] hover:underline"
                    >
                      Искать по всему Казахстану
                    </button>
                  )}
                </div>
              )}

              {!searching && businesses.length > 0 && (
                <div className="space-y-2.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#858B98] px-1">
                    Найденные компании ({businesses.length})
                  </div>
                  {businesses.map((b) => (
                    <Link
                      key={b.id}
                      href={`/${b.slug}`}
                      className="group flex items-center justify-between gap-3 bg-white p-4 rounded-[20px] border border-[#E9ECF1]/80 shadow-tiyin-card hover:shadow-tiyin-card-hover hover:border-[#168BFF]/40 tiyin-press"
                    >
                      <div className="flex items-start gap-3.5 min-w-0">
                        <div className="w-12 h-12 rounded-[16px] bg-[#E8F3FF] text-[#168BFF] flex items-center justify-center shrink-0">
                          <Store className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-base text-[#08090D] group-hover:text-[#168BFF] transition truncate">
                              {b.name}
                            </span>
                            {b.category && (
                              <span className="px-2.5 py-0.5 rounded-full bg-[#F1F3F6] text-[#4E5564] text-[11px] font-semibold">
                                {b.category}
                              </span>
                            )}
                          </div>
                          {b.tagline && (
                            <p className="text-xs sm:text-sm text-[#858B98] line-clamp-1 mt-0.5">
                              {b.tagline}
                            </p>
                          )}
                          {(b.city || b.address) && (
                            <div className="inline-flex items-center gap-1 text-xs text-[#858B98] mt-1">
                              <MapPin className="w-3.5 h-3.5 shrink-0 text-[#168BFF]" />
                              <span className="truncate">
                                {[b.city, b.address].filter(Boolean).join(", ")}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                      <span className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#E8F3FF] text-[#0B6FD6] text-xs sm:text-sm font-bold">
                        Открыть
                        <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* RIGHT COLUMN */}
          <div className="lg:col-span-5 flex justify-center lg:justify-end">
            <PhoneDemo />
          </div>
        </div>
      </main>

      {/* Bottom Business CTA */}
      <section className="py-6 px-4 mt-4">
        <div className="max-w-5xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-6 bg-[#08090D] text-white rounded-[28px] p-7 sm:p-9 shadow-tiyin-float border border-white/10">
          <div className="text-center sm:text-left">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#168BFF]/20 text-[#54ABFF] text-[11px] font-bold uppercase tracking-wider mb-3">
              <Sparkles className="w-3 h-3" />
              TIYIN OS для бизнеса
            </span>
            <h2 className="text-xl sm:text-2xl font-extrabold tracking-[-0.02em] mb-1.5">
              У вас свой бизнес или услуги?
            </h2>
            <p className="text-[#858B98] text-sm max-w-lg">
              Создайте платформу своего бизнеса в TIYIN OS: витрина по QR,
              каталог, онлайн-оплата, доставка и TIYIN AI 24/7.
            </p>
          </div>
          <Link
            href={
              userEmail && (profile?.role === "business" || isAdmin)
                ? "/dashboard"
                : "/auth?mode=business&tab=register"
            }
            className="w-full sm:w-auto shrink-0 inline-flex items-center justify-center gap-2 px-6 py-4 rounded-[16px] bg-[#168BFF] hover:bg-[#0C79EB] text-white font-bold text-sm sm:text-base tiyin-press shadow-tiyin-blue"
          >
            <Building2 className="w-5 h-5" />
            <span>Создать платформу</span>
          </Link>
        </div>
      </section>

      <SiteFooter showPricingSection={true} />
    </div>
  );
}
