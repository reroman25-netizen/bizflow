"use client";

import Image from "next/image";
import Link from "next/link";
import { useRef, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import type { BusinessDestination } from "@/lib/tiyinOsRoutes";
import type { Banner } from "./content";

export function Carousel({ items, destination, open }: { items: readonly Banner[]; destination: (service: BusinessDestination) => string; open?: (service: BusinessDestination) => void }) {
  const [active, setActive] = useState(0);
  const track = useRef<HTMLUListElement>(null);
  function go(index: number) {
    const rail = track.current;
    const first = rail?.children[0] as HTMLElement | undefined;
    const slide = rail?.children[index] as HTMLElement | undefined;
    if (!rail || !slide || !first) return;
    rail.scrollTo({
      left: slide.offsetLeft - first.offsetLeft,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

  if (!items.length) return null;
  return <section className="os-banners" aria-label="Возможности TIYIN">
    <ul ref={track} className="os-banners-track" data-single={items.length === 1 || undefined} onScroll={(event) => {
      if (items.length < 2) return;
      const rail = event.currentTarget;
      const stride = (rail.children[1] as HTMLElement).offsetLeft - (rail.children[0] as HTMLElement).offsetLeft;
      if (stride) setActive(Math.max(0, Math.min(items.length - 1, Math.round(rail.scrollLeft / stride))));
    }}>
      {items.map((banner, index) => <li key={banner.id} className="os-banner" data-tone={banner.tone}>
        <div className="os-banner-copy">
          <span className="os-banner-label">{banner.label}</span>
          <h2>{banner.title}</h2>
          <p>{banner.description}</p>
          {open
            ? <button type="button" className="os-cta" onClick={() => open(banner.destination)}>
              {banner.action}<ArrowUpRight size={13} aria-hidden />
            </button>
            : <Link href={destination(banner.destination)} className="os-cta">
              {banner.action}<ArrowUpRight size={13} aria-hidden />
            </Link>}
        </div>
        {banner.image
          ? <Image className="os-banner-art" alt="" src={banner.image} fill sizes="(max-width: 600px) 47vw, 315px" preload={index === 0} />
          : <span className="os-banner-symbol" aria-hidden><banner.icon /></span>}
      </li>)}
    </ul>
    {items.length > 1 && <div className="os-dots">
      {items.map((banner, index) => <button key={banner.id} type="button"
        aria-label={"Баннер " + (index + 1)} aria-current={active === index || undefined}
        onClick={() => go(index)}><span /></button>)}
    </div>}
  </section>;
}
