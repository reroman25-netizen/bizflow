"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowUpRight, Bell, BriefcaseBusiness, ChevronRight, GraduationCap, UserRound } from "lucide-react";
import { BottomSheet } from "@/components/ui";
import { businessHref, type BusinessDestination } from "@/lib/tiyinOsRoutes";
import { Carousel } from "./Carousel";
import { banners, information, promotion, services } from "./content";
import { TelegramInsets } from "./TelegramInsets";
import "./home.css";

type Panel = Exclude<(typeof information)[number]["id"], "support">;

function Row({ title, description, icon, tone, href, choose }: {
  title: string; description?: string; icon: ReactNode; tone: string; href?: string;
  choose?: () => void;
}) {
  const contents = <>
    <span className="os-row-icon" data-tone={tone} aria-hidden>{icon}</span>
    <span className="os-row-text"><strong>{title}</strong>{description && <small>{description}</small>}</span>
    <ChevronRight className="os-chevron" size={16} aria-hidden />
  </>;
  return href ? <Link href={href} className="os-row">{contents}</Link>
    : <button type="button" className="os-row" onClick={choose}>{contents}</button>;
}

export function Home({ work, empty = false, error, open, destination = businessHref }: {
  work?: ReactNode;
  empty?: boolean;
  error?: string;
  open?: (destination: BusinessDestination) => void;
  destination?: (service?: BusinessDestination) => string;
}) {
  const [panel, show] = useState<Panel>();
  const target = (service: BusinessDestination) =>
    open ? { choose: () => open(service) } : { href: destination(service) };
  const content = <div className="os-home" data-ui-theme="light">
      <header className="os-header">
        <div><h1>TIYIN OS</h1><p>Business Ecosystem</p></div>
        <nav aria-label="Аккаунт">
          {open ? <>
            <button type="button" aria-label="Уведомления" onClick={() => open("notifications")}><Bell size={20} /></button>
            <button type="button" aria-label="Профиль пользователя" onClick={() => open("profile")}><UserRound size={20} /></button>
          </> : <>
            <Link href={destination("notifications")} aria-label="Уведомления"><Bell size={20} /></Link>
            <Link href="/auth/security" aria-label="Профиль пользователя"><UserRound size={20} /></Link>
          </>}
        </nav>
      </header>
      <Carousel items={banners} destination={destination} open={open} />
      {work ?? <section className="ui-panel os-group" aria-label="Рабочее пространство">
        {error && <p className="os-status" role="alert">{error}</p>}
        <Row title={empty ? "Создать бизнес" : "Войти или создать бизнес"}
          icon={<BriefcaseBusiness size={20} />} tone="dark" href={destination()} />
      </section>}
      <section className="os-section" aria-labelledby="os-services-title">
        <h2 id="os-services-title">Сервисы</h2>
        <div className="ui-panel os-group">
          {services.map((service) => <Row key={service.id} title={service.title} description={service.description}
            icon={<service.icon size={21} />} tone={service.tone} {...target(service.id)} />)}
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
            tone={item.tone} {...(item.id === "support" ? target("support") : { choose: () => show(item.id) })} />)}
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
    </div>;
  return work ? content : <TelegramInsets>{content}</TelegramInsets>;
}
