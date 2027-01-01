"use client";

import { useEffect, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";

export function DeliveryMap(props: {
  pickupLat: number;
  pickupLng: number;
  cityLabel: string;
  couriers: { is_online: boolean; is_active: boolean; name: string; last_lat: number | null; last_lng: number | null }[];
  activeDeliveries: { dropoff_lat: number | null; dropoff_lng: number | null; dropoff_address: string; order?: { order_code: string } | null }[];
  pickupPoints?: { lat: number | null; lng: number | null; address: string }[];
  fullscreen?: boolean;
  interactiveSelect?: boolean;
  onSelectCoords?: (lat: number, lng: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<unknown>(null);
  const [tilesUnavailable, setTilesUnavailable] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    let cancelled = false;
    import("leaflet")
      .then((LAny) => {
        if (cancelled || !containerRef.current || !LAny) return;
        const L = LAny as unknown as {
          map: (el: HTMLElement, opts?: Record<string, unknown>) => {
            setView: (c: [number, number], z: number) => void;
            fitBounds: (b: [number, number][], opts?: Record<string, unknown>) => void;
            on: (evt: string, fn: (e: { latlng: { lat: number; lng: number } }) => void) => void;
            remove: () => void;
          };
          tileLayer: (url: string, opts?: Record<string, unknown>) => { addTo: (m: unknown) => void; on: (name: string, fn: () => void) => void };
          divIcon: (opts: Record<string, unknown>) => unknown;
          marker: (c: [number, number], opts?: Record<string, unknown>) => {
            addTo: (m: unknown) => { bindPopup: (html: string) => void };
          };
        };

        if (mapRef.current) {
          try {
            (mapRef.current as { remove: () => void }).remove();
          } catch {
            // ignore
          }
          mapRef.current = null;
        }

        const map = L.map(containerRef.current, {
          zoomControl: true,
          attributionControl: false,
        });
        mapRef.current = map;

        const tiles = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19 });
        tiles.on("tileerror", () => { if (!cancelled) setTilesUnavailable(true); });
        tiles.addTo(map);

        const safe = (value: string) => {
          const el = document.createElement("span");
          el.textContent = value;
          return el.innerHTML;
        };
        const makePin = (bg: string, label: string) =>
          L.divIcon({
            className: "",
            html: `<div style="background:${bg};color:#fff;font-weight:800;font-size:11px;padding:4px 8px;display:inline-block;width:max-content;border-radius:999px;border:2px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,0.28);white-space:nowrap;transform:translate(-50%,-50%)">${safe(label)}</div>`,
            iconSize: [0, 0],
          });

        const bounds: [number, number][] = [];
        const storePt: [number, number] = [props.pickupLat, props.pickupLng];
        if (props.interactiveSelect || (!props.pickupPoints?.length && props.cityLabel)) {
          bounds.push(storePt);
          L.marker(storePt, { icon: makePin("#08090D", "Точка забора") })
            .addTo(map).bindPopup(safe(props.cityLabel));
        }

        if (!props.interactiveSelect) {
          const seen = new Set<string>();
          for (const point of props.pickupPoints ?? []) {
            if (point.lat == null || point.lng == null) continue;
            const key = `${point.lat},${point.lng}:${point.address}`;
            if (seen.has(key)) continue;
            seen.add(key);
            const coords: [number, number] = [Number(point.lat), Number(point.lng)];
            bounds.push(coords);
            L.marker(coords, { icon: makePin("#08090D", "Точка забора") })
              .addTo(map).bindPopup(safe(point.address));
          }
          for (const c of props.couriers) {
            if (c.is_active && c.is_online && c.last_lat != null && c.last_lng != null) {
              const pt: [number, number] = [Number(c.last_lat), Number(c.last_lng)];
              bounds.push(pt);
              L.marker(pt, { icon: makePin("#0071E3", `🛵 ${c.name}`) })
                .addTo(map)
                .bindPopup(safe(`${c.name} · на смене`));
            }
          }

          for (const d of props.activeDeliveries) {
            if (d.dropoff_lat != null && d.dropoff_lng != null) {
              const pt: [number, number] = [Number(d.dropoff_lat), Number(d.dropoff_lng)];
              bounds.push(pt);
              L.marker(pt, {
                icon: makePin("#34C759", `📍 ${d.order?.order_code || "Клиент"}`),
              })
                .addTo(map)
                .bindPopup(safe(d.dropoff_address));
            }
          }
        }

        if (bounds.length > 1) {
          map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
        } else {
          map.setView(storePt, 14);
        }

        if (props.interactiveSelect && props.onSelectCoords) {
          map.on("click", (e) => {
            props.onSelectCoords?.(
              Number(e.latlng.lat.toFixed(6)),
              Number(e.latlng.lng.toFixed(6))
            );
          });
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      (mapRef.current as { remove: () => void } | null)?.remove();
      mapRef.current = null;
    };
  }, [
    props.pickupLat,
    props.pickupLng,
    props.cityLabel,
    props.couriers,
    props.activeDeliveries,
    props.pickupPoints,
    props.interactiveSelect,
    props.onSelectCoords,
  ]);

  return (
    <div className={`relative w-full ${props.fullscreen ? "h-full" : "h-52 sm:h-60"} rounded-[24px] overflow-hidden border border-tiyin-bg bg-tiyin-bg shadow-xs`}>
      <div ref={containerRef} className="w-full h-full z-0" />
      {tilesUnavailable && <p className="absolute bottom-3 left-3 z-10 rounded-lg bg-white px-2 py-1 text-xs">Подложка карты недоступна</p>}
    </div>
  );
}
