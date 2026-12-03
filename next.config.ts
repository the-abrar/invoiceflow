import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: {
    position: "bottom-right",
  },
  // @react-pdf/renderer imports native modules (pdfkit, font loading) that
  // Next.js server components should externalise rather than bundle.
  serverExternalPackages: ["@react-pdf/renderer"],
  // Ensure bundled font files are traced into the serverless bundle so the
  // PDF route can read them via Font.register on Vercel.
  outputFileTracingIncludes: { "*": ["src/assets/fonts/**/*"] },
  headers: async () => [
    {
      source: "/invoice/:path*",
      headers: [
        {
          key: "X-Robots-Tag",
          value: "noindex, nofollow, noarchive",
        },
        {
          key: "Referrer-Policy",
          value: "no-referrer",
        },
        {
          key: "Cache-Control",
          value: "no-store, no-cache, must-revalidate",
        },
      ],
    },
    {
      source: "/:path*",
      headers: [
        {
          key: "X-Frame-Options",
          value: "DENY",
        },
        {
          key: "X-Content-Type-Options",
          value: "nosniff",
        },
        {
          key: "Referrer-Policy",
          value: "strict-origin-when-cross-origin",
        },
        {
          key: "Permissions-Policy",
          value: "camera=(), microphone=(), geolocation=()",
        },
      ],
    },
  ],
};

export default nextConfig;
