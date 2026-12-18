import { memo, useId } from "react";

export type Service =
  | "apps"
  | "products"
  | "catalog"
  | "payments"
  | "delivery"
  | "crm"
  | "analytics"
  | "cashback"
  | "ai";

export const ServiceArt = memo(function ServiceArt({
  kind,
}: {
  kind: Service;
}) {
  const id = useId();
  const paint = (name: string) => "url(#" + id + name + ")";
  const blue = paint("blue"),
    snow = paint("snow"),
    ink = paint("ink"),
    edge = paint("edge");
  const lift = "service-lift";
  const profile = (x: number, y: number, color: string) => (
    <g transform={`translate(${x} ${y})`} fill={color}>
      <path d="M-19 21a19 17 0 0 1 38 0q0 8-19 8t-19-8" />
      <circle cy="-9" r="13" stroke="#fff" strokeOpacity=".4" />
    </g>
  );
  const scenes = {
    apps: () => (<>
      <g transform="rotate(13 75 50)">
        <rect x="59" y="6" width="50" height="86" rx="12" fill="#6582ba" />
        <rect
          x="56"
          y="3"
          width="50"
          height="86"
          rx="12"
          fill="#cce5ff"
          stroke="white"
          strokeWidth="3"
        />
        <rect x="71" y="8" width="19" height="4" rx="2" fill="#16375b" />
        {[0, 1, 2, 3].map((i) => (
          <rect
            key={i}
            x={61 + (i % 2) * 22}
            y={20 + Math.floor(i / 2) * 23}
            rx="6"
            width="18"
            height="18"
            fill={i === 1 ? "white" : blue}
          />
        ))}
      </g>
      <g className={lift}>
        <rect
          x="24"
          y="28"
          width="43"
          height="43"
          rx="13"
          transform="rotate(-12 46 50)"
          fill={blue}
          stroke="#b6e3ff"
        />
        <path
          d="M35 52l21-5M43 39l5 21"
          stroke="white"
          strokeLinecap="round"
          strokeWidth="5"
        />
      </g>
    </>),
    products: () => (
      <g transform="rotate(7 70 45)">
        <rect
          x="26"
          y="17"
          width="60"
          height="63"
          rx="10"
          fill={snow}
          transform="rotate(-22 56 49)"
        />
        <g className={lift}>
          <rect x="40" y="15" width="62" height="65" rx="10" fill={edge} />
          <rect x="37" y="12" width="62" height="65" rx="10" fill={blue} />
          <path
            d="M54 32v-6a14 14 0 0 1 28 0v6"
            fill="none"
            stroke="#0747ba"
            strokeWidth="6"
            strokeLinecap="round"
          />
          <path
            d="M54 30v-6a14 14 0 0 1 28 0v6"
            fill="none"
            stroke={snow}
            strokeWidth="4"
            strokeLinecap="round"
          />
          <path
            d="M57 46h23m-12 0v16"
            stroke="white"
            strokeWidth="5"
            strokeLinecap="round"
          />
        </g>
        <path d="M90 47h22l6 6v27H84V53Z" fill={snow} />
        <path d="M112 47v28l6 5V53" fill={edge} />
        <path
          d="M94 53v-6a6 6 0 0 1 12 0v6"
          fill="none"
          stroke="#91a8d2"
          strokeWidth="3"
        />
      </g>
    ),
    catalog: () => (
      <g transform="rotate(4 70 50)">
        <rect x="26" y="25" width="88" height="56" rx="7" fill={edge} />
        <rect x="23" y="23" width="83" height="56" rx="7" fill={snow} />
        <rect x="34" y="41" width="22" height="38" rx="3" fill={ink} />
        <rect x="64" y="42" width="34" height="27" rx="4" fill={blue} />
        <path
          d="M69 61l12-14m-6 17 14-17"
          stroke="#fff"
          strokeOpacity=".45"
          strokeWidth="3"
        />
        <g className={lift}>
          {Array.from({ length: 6 }, (_, i) => (
            <path
              key={i}
              transform={`translate(${16 + i * 17} 0)`}
              d="M0 34l9-20h15l-7 20v4a8.5 8.5 0 0 1-17 0Z"
              fill={i % 2 ? snow : blue}
            />
          ))}
        </g>
      </g>
    ),
    payments: () => (
      <g transform="rotate(-14 70 47)">
        <rect x="34" y="11" width="82" height="53" rx="9" fill={blue} />
        <path d="M35 25h80" stroke="#fff" strokeOpacity=".5" strokeWidth="6" />
        <rect x="19" y="28" width="90" height="54" rx="10" fill="#071124" />
        <rect x="17" y="25" width="90" height="54" rx="10" fill={ink} />
        <rect x="29" y="53" width="17" height="12" rx="3" fill={snow} />
        <g
          className="service-pulse"
          fill="none"
          stroke="white"
          strokeWidth="3"
          strokeLinecap="round"
        >
          <path d="M78 43q3 4 0 8m6-12q6 8 0 16m6-20q9 12 0 24" />
        </g>
      </g>
    ),
    delivery: () => (
      <g>
        <path
          d="M14 75h104"
          stroke="#59acff"
          strokeDasharray="5 3"
          strokeWidth="2"
        />
        <path d="M13 54l13-20h40V23h49q6 0 6 7v38H13Z" fill={snow} />
        <path d="M13 55h41l9-21h8v36H13Z" fill={edge} />
        <path d="M18 52l10-15h26l-7 15Zm37 0 6-14h5v14Z" fill={ink} />
        <rect x="11" y="62" width="42" height="8" rx="3" fill={ink} />
        <path d="M73 56h48" stroke={blue} strokeWidth="6" />
        {[29, 62, 107].map((x) => (
          <g key={x}>
            <circle cx={x} cy="70" r="10" fill={ink} />
            <circle cx={x} cy="70" r="5" fill={snow} />
          </g>
        ))}
        <g className={lift}>
          <path
            d="M96 49Q77 32 77 22a19 19 0 0 1 38 0q0 10-19 27"
            fill={blue}
          />
          <circle cx="96" cy="22" r="8" fill={snow} />
        </g>
      </g>
    ),
    crm: () => (
      <g>
        <path
          d="M32 44Q68-12 108 44"
          fill="none"
          stroke="#6fb4ff"
          strokeDasharray="4 3"
          strokeWidth="3"
        />
        {profile(35, 42, snow)}
        {profile(102, 40, ink)}
        <g className={lift} transform="translate(0 0)">
          {profile(68, 51, blue)}
        </g>
      </g>
    ),
    analytics: () => (
      <g>
        {[23, 43, 66].map((h, i) => (
          <g
            key={h}
            className="service-grow"
            transform={`translate(${25 + i * 31} ${80 - h})`}
          >
            <rect width="26" height={h} rx="5" fill={i === 0 ? edge : ink} />
            <rect
              width="21"
              height={h - 2}
              rx="4"
              fill={i === 0 ? snow : blue}
            />
          </g>
        ))}
        <path
          d="m22 43 22-22 12 3L75 7m-13 1 13-1-1 12"
          stroke={blue}
          strokeWidth="5"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </g>
    ),
    cashback: () => (
      <g transform="rotate(-8 70 50)">
        <rect x="30" y="34" width="80" height="46" rx="6" fill={blue} />
        <path d="M60 36h17v44H60Z" fill={snow} />
        <g className={lift}>
          <path
            d="M69 31C10-3 76 1 69 31c-5-30 59-33 0 0Z"
            fill="none"
            stroke={blue}
            strokeWidth="8"
          />
          <rect x="24" y="28" width="92" height="16" rx="4" fill={snow} />
          <path d="M60 28h17v16H60Z" fill={blue} />
        </g>
      </g>
    ),
    ai: () => (
      <g transform="rotate(12 70 45)">
        {[0, 90, 180, 270].map((a) => (
          <path
            key={a}
            transform={`rotate(${a} 70 45)`}
            d="M49 5v10m14-10v10M77 5v10M91 5v10"
            stroke={edge}
            strokeWidth="7"
            strokeLinecap="round"
          />
        ))}
        <rect x="37" y="12" width="69" height="69" rx="14" fill={edge} />
        <rect x="35" y="10" width="68" height="68" rx="14" fill={snow} />
        <rect x="41" y="16" width="56" height="56" rx="11" fill={blue} />
        <path
          className="service-pulse"
          d="M53 55l10-23 10 23M57 48h12m13-16v23"
          fill="none"
          stroke="white"
          strokeWidth="5"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </g>
    ),
  };
  return (
    <svg viewBox="0 0 140 96" aria-hidden className="service-art">
      <defs>
        {[
          ["blue", "#66ccff", "#168bff", "#0744c7"],
          ["snow", "#fff", "#edf4ff", "#a6bce3"],
          ["ink", "#63799d", "#283c60", "#10192f"],
          ["edge", "#d0e1ff", "#92abd4", "#617fac"],
        ].map(([name, a, b, c]) => (
          <linearGradient key={name} id={id + name} x2=".75" y2="1">
            <stop stopColor={a} />
            <stop offset=".52" stopColor={b} />
            <stop offset="1" stopColor={c} />
          </linearGradient>
        ))}
        <radialGradient id={id + "shadow"}>
          <stop stopColor="#345793" stopOpacity=".32" />
          <stop offset="1" stopColor="#345793" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="70" cy="81" rx="66" ry="12" fill={paint("shadow")} />
      {scenes[kind]()}
    </svg>
  );
});
