/** @type {import('next').NextConfig} */
const nextConfig = {
  async headers() {
    return [{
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
  eslint: {
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
