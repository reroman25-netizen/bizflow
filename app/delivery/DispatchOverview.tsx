"use client";

import { useEffect, useRef } from "react";
import { ArrowDownRight, ArrowUpRight, ChevronDown } from "lucide-react";
import type { DispatchOverview as Summary, DispatchPeriod } from "@/lib/deliveryDispatchOverview";

function Trend({ points }: { points: number[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    function draw() {
      if (!canvas) return;
      const width = canvas.clientWidth, height = canvas.clientHeight;
      const ratio = window.devicePixelRatio || 1;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.scale(ratio, ratio);
      const values = points.length === 1 ? [points[0], points[0]] : points;
      const max = Math.max(1, ...values);
      const coords = values.map((value, i) => ({
        x: 2 + i * (width - 4) / (values.length - 1),
        y: height - 8 - value * (height - 15) / max,
      }));
      const color = getComputedStyle(canvas).getPropertyValue("--tiyin-blue").trim() || "#0071e3";
      const gradient = ctx.createLinearGradient(0, 0, 0, height);
      gradient.addColorStop(0, "#0071e336");
      gradient.addColorStop(1, "#0071e300");
      ctx.beginPath();
      ctx.moveTo(coords[0].x, coords[0].y);
      for (let i = 1; i < coords.length; i++) {
        const a = coords[i - 1], b = coords[i], mid = (a.x + b.x) / 2;
        ctx.bezierCurveTo(mid, a.y, mid, b.y, b.x, b.y);
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.lineCap = "round";
      ctx.stroke();
      ctx.lineTo(coords.at(-1)!.x, height);
      ctx.lineTo(coords[0].x, height);
      ctx.closePath();
      ctx.fillStyle = gradient;
      ctx.fill();
    }
    draw();
    const resize = new ResizeObserver(draw);
    resize.observe(canvas);
    return () => resize.disconnect();
  }, [points]);
  return <canvas ref={ref} className="ds-trend" role="img"
    aria-label={`Заказы по интервалам: ${points.join(", ")}`} />;
}

type Props = {
  period: DispatchPeriod;
  changePeriod: (period: DispatchPeriod) => void;
  summary?: Summary;
  unavailable: boolean;
  online: number;
  team: number;
};

export function DispatchOverview({ period, changePeriod, summary, unavailable, online, team }: Props) {
  const number = new Intl.NumberFormat("ru-KZ");
  const change = summary && summary.previous > 0
    ? Math.round((summary.total / summary.previous - 1) * 100) : null;
  return <section className="ds-card ds-overview" aria-labelledby="ds-overview-title" aria-busy={!summary && !unavailable}>
    <div className="ds-between">
      <h2 id="ds-overview-title">Обзор доставок</h2>
      <label className="ds-period">
        <select aria-label="Период обзора" value={period} onChange={e => changePeriod(e.target.value as DispatchPeriod)}>
          <option value="today">Сегодня</option><option value="week">Неделя</option><option value="month">Месяц</option>
        </select>
        <ChevronDown size={15} aria-hidden />
      </label>
    </div>
    <p className="ds-overview-label">Всего заказов</p>
    <div className="ds-total">
      <strong>{summary ? number.format(summary.total) : "—"}</strong>
      {change !== null && <span className={change > 0 ? "ds-green" : change < 0 ? "ds-red" : "ds-muted"}
        aria-label={`Изменение к предыдущему периоду: ${change}%`}>
        {change > 0 ? <ArrowUpRight size={16} /> : change < 0 ? <ArrowDownRight size={16} /> : null}{number.format(Math.abs(change))}%
      </span>}
    </div>
    {summary && summary.total > 0 ? <Trend points={summary.points} /> :
      <div className="ds-trend-empty">{unavailable ? "Обзор недоступен" : summary ? "За этот период заказов пока нет" : "Загрузка обзора…"}</div>}
    <dl className="ds-metrics">
      <div><dd className="ds-green">{summary ? number.format(summary.completed) : "—"}</dd><dt>Завершено</dt></div>
      <div><dd className="ds-blue">{summary ? number.format(summary.active) : "—"}</dd><dt>Активные</dt></div>
      <div><dd>{online}<small> / {team}</small></dd><dt>На смене</dt></div>
    </dl>
  </section>;
}
