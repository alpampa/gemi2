import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

const scriptSrc = [
  "'self'",
  "'unsafe-inline'",
  ...(isDev ? ["'unsafe-eval'"] : []),
  "https://va.vercel-scripts.com",
];

const nextConfig: NextConfig = {
  /**
   * `standalone` yalnızca Docker imajı için gerekir (apps/web/Dockerfile
   * NEXT_OUTPUT=standalone ile derler). Standart `next build` normal çıktı
   * üretir; böylece `next start`-tabanlı Playwright e2e kurulumu çalışır.
   */
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  transpilePackages: ['react-map-gl', 'mapbox-gl', 'zustand', 'framer-motion', 'lucide-react'],
  experimental: {
    cpus: 2,
    // Güvenlik yükseltme işaretçisi (next upgrade --agent=security, 16.4.0 → 16.4.5)
    agentUpgrade: "security",
  },
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          {
            key: "Cache-Control",
            value: "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
          },
          {
            key: "Service-Worker-Allowed",
            value: "/",
          },
        ],
      },
      {
        source: "/api/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
          },
        ],
      },
      {
        source: "/(.*)",
        headers: [
          {
            key: "X-DNS-Prefetch-Control",
            value: "on",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          {
            key: "X-Frame-Options",
            value: "SAMEORIGIN",
          },
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "Referrer-Policy",
            value: "origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(self)",
          },
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              `script-src ${scriptSrc.join(" ")}`,
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' blob: data: https://server.arcgisonline.com https://*.basemaps.cartocdn.com https://*.tile.openstreetmap.org https://tiles.openseamap.org https://images.unsplash.com https://sehirhatlari.istanbul https://www.ido.com.tr https://www.mavimarmara.net https://mavimarmara.net https://www.denturavrasya.com https://turyol.com",
              "font-src 'self' data:",
              "connect-src 'self' https://api.open-meteo.com https://marine-api.open-meteo.com https://server.arcgisonline.com https://*.basemaps.cartocdn.com https://*.tile.openstreetmap.org https://tiles.openseamap.org https://images.unsplash.com https://va.vercel-scripts.com https://*.vercel-insights.com",
              "frame-src 'self' https://www.marinetraffic.com https://www.vesselfinder.com",
              "frame-ancestors 'self'",
              "form-action 'self'",
              "worker-src 'self' blob:",
              "object-src 'none'",
              "base-uri 'self'",
              // Vercel terminates HTTPS. Local production-build tests use HTTP.
              ...(!isDev && process.env.VERCEL === "1" ? ["upgrade-insecure-requests"] : []),
            ].join("; "),
          },
        ],
      },
    ];
  },
};

export default nextConfig;
