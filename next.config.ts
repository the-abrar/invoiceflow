import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: {
    position: "bottom-right",
  },
  // @react-pdf/renderer and Prisma's adapter-pg import optional native
  // modules (pdfkit/font loading, pg-native) that Next.js server components
  // should externalise rather than bundle. pg-native is optional in pg and is
  // not installed; externalise it so the server/edge builds never try to
  // resolve it (Vercel has no native build tools).
  serverExternalPackages: ["@react-pdf/renderer", "pg", "pg-native", "@prisma/adapter-pg"],
  // Ensure bundled font files are traced into the serverless bundle so the
  // PDF route can read them via Font.register on Vercel.
  outputFileTracingIncludes: { "*": ["src/assets/fonts/**/*"] },
  webpack: (config, { isServer }) => {
    if (isServer) {
      config.resolve.alias = {
        ...(config.resolve.alias ?? {}),
        // pg-native is an optional native dependency of `pg` and is not
        // installed (no native build tools on Vercel). Alias to false so the
        // server build never attempts to resolve it.
        "pg-native": false,
      };
    }
    return config;
  },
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
