/** @type {import('next').NextConfig} */
const nextConfig = {
  agentRules: false,
  ...(process.env.TIYIN_DELIVERY_STAND === "1" ? { devIndicators: false } : {}),
  ...(process.env.CODEX_PREVIEW_HOST ? {
    allowedDevOrigins: [process.env.CODEX_PREVIEW_HOST, "127.0.0.1"],
    distDir: ".next-os-preview",
  } : {}),
  experimental: { agentUpgrade: false },
  async redirects() {
    return [{source:"/",has:[{type:"host",value:"id[.]tiyin[.]kz"}],destination:"/auth",permanent:false},{source:"/",has:[{type:"host",value:"app[.]tiyin[.]kz"}],destination:"/consumer/home",permanent:false}];
  },
  async headers() {
    return [{
      source: "/auth/:flow(consent|sso)",
      headers: [
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'none'; form-action 'none'; script-src 'self' 'unsafe-inline'" },
        { key: "X-Frame-Options", value: "DENY" },
      ],
    },{source:"/auth/:path*",headers:[{key:"Cache-Control",value:"private, no-store"},{key:"Referrer-Policy",value:"no-referrer"}]},{
      source: "/design-system/business-preview/:path*",
      headers: [
        { key: "Content-Security-Policy", value: "connect-src 'none'; form-action 'none'; worker-src 'none'; script-src 'self' 'unsafe-inline' 'unsafe-eval'" },
        { key: "Cache-Control", value: "private, no-store" },
      ],
    }, {
      source: "/:businessRoute(dashboard|business)/:path*",
      headers: [{ key: "Content-Security-Policy", value: "script-src 'self' 'unsafe-inline' https://telegram.org/js/telegram-web-app.js" }],
    }, {
      source: "/track/:path*",
      headers: [
        { key: "Content-Security-Policy", value: "script-src 'self' 'unsafe-inline'" },
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "Cache-Control", value: "private, no-store" },
      ],
    }];
  },
};

export default nextConfig;
