/** @type {import('next').NextConfig} */
const nextConfig = {
  async redirects() {
    return [{source:"/",has:[{type:"host",value:"app[.]tiyin[.]kz"}],destination:"/consumer/home",permanent:false}];
  },
  async headers() {
    return [{
      source: "/design-system/business-preview/:path*",
      headers: [
        { key: "Content-Security-Policy", value: "connect-src 'none'; form-action 'none'; worker-src 'none'; script-src 'self' 'unsafe-inline' 'unsafe-eval'" },
        { key: "Cache-Control", value: "private, no-store" },
      ],
    }, {
      source: "/dashboard",
      headers: [{ key: "Content-Security-Policy", value: "script-src 'self' 'unsafe-inline'" }],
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
