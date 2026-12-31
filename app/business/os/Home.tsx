"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowUpRight, Bell, BriefcaseBusiness, ChevronRight, GraduationCap, UserRound } from "lucide-react";
import { BottomSheet } from "@/components/ui";
import { getSupabaseClient } from "@/lib/supabaseClient";
import { businessHref, type BusinessDestination } from "@/lib/tiyinOsRoutes";
import { Carousel } from "./Carousel";
import { banners, information, promotion, services } from "./content";
import { TelegramInsets } from "./TelegramInsets";
import "./home.css";

type Workspace = { state: "loading" | "guest" | "empty" | "error" } | { state: "ready"; name: string };
type Panel = Exclude<(typeof information)[number]["id"], "support">;

function Row({ title, description, icon, tone, href, choose, action }: {
  title: string; description?: string; icon: ReactNode; tone: string; href?: string;
  choose?: () => void; action?: string;
}) {
  const contents = <>
    <span className="os-row-icon" data-tone={tone} aria-hidden>{icon}</span>
    <span className="os-row-text"><strong>{title}</strong>{description && <small>{description}</small>}</span>
    {action ? <span className="os-row-action">{action}</span> : <ChevronRight className="os-chevron" size={16} aria-hidden />}
  </>;
  return href ? <Link href={href} className="os-row">{contents}</Link>
    : <button type="button" className="os-row" onClick={choose}>{contents}</button>;
}

function useWorkspace(preview?: Workspace) {
  const [data, setData] = useState<Workspace>(preview ?? { state: "loading" });
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (preview) {
      setData(preview);
      return;
    }
    const abort = new AbortController();
    async function read() {
      const supabase = getSupabaseClient();
      const session = await supabase.auth.getSession();
      if (session.error) return { state: "error" } as const;
      if (!session.data.session) return { state: "guest" } as const;
      const user = await supabase.auth.getUser();
      if (user.error || !user.data.user) return { state: "error" } as const;
      if (user.data.user.is_anonymous) return { state: "guest" } as const;
      if (user.data.user.id !== session.data.session.user.id) return { state: "error" } as const;
      const { data, error } = await supabase.from("businesses").select("name")
        .eq("owner_id", user.data.user.id).abortSignal(abort.signal).maybeSingle();
      if (error) return { state: "error" } as const;
      return data ? { state: "ready", name: data.name } as const : { state: "empty" } as const;
    }
    read().then(
      (result) => { if (!abort.signal.aborted) setData(result); },
      () => { if (!abort.signal.aborted) setData({ state: "error" }); },
    );
    return () => abort.abort();
  }, [attempt, preview]);
  return { data, retry: () => { setData({ state: "loading" }); retry((old) => old + 1); } };
}

export function Home({ preview }: { preview?: Workspace }) {
  const workspace = useWorkspace(preview);
  const [panel, show] = useState<Panel>();
  const destination = (service?: BusinessDestination) => {
    if (!preview) return businessHref(service);
    const base = "/design-system/business-preview";
    const params = new URLSearchParams({ from: "os" });
    if (service) params.set("service", service);
    if (workspace.data.state === "empty") params.set("state", "create");
    return base + "?" + params.toString();
  };
  const profile = preview || workspace.data.state === "ready" ? destination("profile") : "/auth/security";

  return <TelegramInsets>
    <main className="os-home">
      <header className="os-header">
        <div><h1>TIYIN OS</h1><p>Business Ecosystem</p></div>
        <nav aria-label="Аккаунт">
          <Link href={destination("notifications")} aria-label="Уведомления"><Bell size={20} /></Link>
          <Link href={profile} aria-label="Профиль пользователя"><UserRound size={20} /></Link>
        </nav>
      </header>
      <Carousel items={banners} destination={destination} />
      <section className="ui-panel os-group os-workspace" aria-label="Кабинет бизнеса">
        <Row title="Кабинет бизнеса" description="Управление вашим бизнесом"
          icon={<BriefcaseBusiness size={21} />} tone="dark" href={destination()} />
        {workspace.data.state === "ready" && <Row title={workspace.data.name}
          description="Ваше рабочее пространство" icon={workspace.data.name.trim().slice(0, 1).toUpperCase()}
          tone="soft" href={destination()} action="Открыть" />}
        {workspace.data.state === "empty" && <Row title="Создать бизнес"
          description="Откройте своё рабочее пространство" icon={<BriefcaseBusiness size={18} />}
          tone="soft" href={destination()} />}
        {workspace.data.state === "guest" && <Row title="Войти или создать бизнес"
          icon={<UserRound size={18} />} tone="soft" href={destination()} />}
        {workspace.data.state === "loading" && <p className="os-status" role="status">Проверяем рабочее пространство…</p>}
        {workspace.data.state === "error" && <div className="os-status">
          <p>Не удалось загрузить данные бизнеса.</p><button type="button" onClick={workspace.retry}>Повторить</button>
        </div>}
      </section>
      <section className="os-section" aria-labelledby="os-services-title">
        <h2 id="os-services-title">Сервисы</h2>
        <div className="ui-panel os-group">
          {services.map((service) => <Row key={service.id} title={service.title} description={service.description}
            icon={<service.icon size={21} />} tone={service.tone} href={destination(service.id)} />)}
        </div>
      </section>
      <button type="button" className="os-promo" onClick={() => show("learn")}>
        <span className="os-promo-icon"><GraduationCap size={24} aria-hidden /></span>
        <span><strong>{promotion.title}</strong><small>{promotion.description}</small></span>
        <ArrowUpRight size={19} aria-hidden />
      </button>
      <section className="os-section" aria-labelledby="os-info-title">
        <h2 id="os-info-title">Информация</h2>
        <div className="ui-panel os-group">
          {information.map((item) => <Row key={item.id} title={item.title} icon={<item.icon size={19} />}
            tone={item.tone} {...(item.id === "support" ? { href: destination("support") } : { choose: () => show(item.id) })} />)}
        </div>
      </section>
      <footer>TIYIN OS · Business Ecosystem</footer>
      {panel && <BottomSheet open title={information.find((item) => item.id === panel)!.title} mode="half" onClose={() => show(undefined)}>
        <div className="os-information">
          {panel === "news" && <article>
            <h3>Главная TIYIN OS</h3>
            <p>На главной можно открыть кабинет бизнеса, приложения, каталог, оплату и доставку.</p>
          </article>}
          {panel === "learn" && <ol>
            <li><Link href={destination()}>Откройте кабинет</Link> или создайте рабочее пространство.</li>
            <li><Link href={destination("catalog")}>Добавьте товары и услуги</Link> в каталог бизнеса.</li>
            <li><Link href={destination("apps")}>Соберите и опубликуйте витрину</Link> в TIYIN APPS.</li>
            <li><Link href={destination("pay")}>Подключите оплату</Link> и настройте <Link href={destination("delivery")}>доставку</Link>.</li>
          </ol>}
          {panel === "about" && <>
            <p>TIYIN OS объединяет приложения, каталог, приём платежей и доставку в одном рабочем пространстве бизнеса.</p>
            <Link href="/terms">Условия использования</Link>
            <Link href="/privacy">Политика конфиденциальности</Link>
          </>}
        </div>
      </BottomSheet>}
    </main>
  </TelegramInsets>;
}
