import type { NextConfig } from "next";
import {
  PHASE_PRODUCTION_BUILD,
  PHASE_PRODUCTION_SERVER,
} from "next/constants";

const baseConfig: NextConfig = {
  serverExternalPackages: ["better-sqlite3"],
  typedRoutes: false,
  // Minimal-footprint build output for the Docker image (see Dockerfile).
  // Purely additive — a plain `next start` (what `npm start` does in dev and
  // in CI) is unaffected and keeps working exactly as before.
  output: "standalone",
  // Build-trace collection (deployment packaging metadata; unused by local
  // `next start`) walks the whole project and OOMs on the huge .nosync dirs
  // — keep it away from them.
  outputFileTracingExcludes: {
    "*": ["node_modules.nosync/**", "data.nosync/**", ".next.nosync/**"],
  },
  poweredByHeader: false,
  // No Strict-Transport-Security here: the image also runs on plain http inside
  // a home network, and whether a host is https-only is up to whoever puts the
  // proxy in front of it.
  headers: () => [
    {
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
      ],
    },
    // Passes on whatever the card-image hosts answer, content type included.
    // Should that ever be a page, it is shown inert: no scripts, no access to
    // this site's cookies.
    {
      source: "/api/card-image",
      headers: [
        {
          key: "Content-Security-Policy",
          value: "default-src 'none'; frame-ancestors 'none'; sandbox",
        },
      ],
    },
  ],
};

// Build output lives under `.next.nosync/`. The project sits in an
// iCloud-synced folder (~/Desktop), and iCloud kept creating conflict copies
// of the build output — e.g. `.next/prod/server 2/` — which broke
// `next start` (it looks for the manifest in `server/`, not `server 2/`).
// macOS iCloud completely ignores any path containing `.nosync`, so putting
// every phase's output under `.next.nosync/` keeps the build artifacts local
// and untouched while staying inside the project. Separate subdirs keep dev /
// prod / e2e from clobbering each other.
//   dev               → .next.nosync/dev
//   build / start     → .next.nosync/prod
//   e2e (CDB_E2E=1)   → .next.nosync/e2e-prod
export default function nextConfig(phase: string): NextConfig {
  // Docker builds run on Linux (no iCloud) and use `output: "standalone"`,
  // which mis-packages the webpack runtime when distDir isn't the stock
  // `.next` (server chunks like webpack-runtime.js go missing → pages render
  // to an empty 200). So inside Docker, keep the default distDir.
  if (process.env.CDB_DOCKER === "1") return baseConfig;
  const isProd =
    phase === PHASE_PRODUCTION_BUILD || phase === PHASE_PRODUCTION_SERVER;
  const sub = isProd
    ? process.env.CDB_E2E === "1"
      ? "e2e-prod"
      : "prod"
    : "dev";
  return { ...baseConfig, distDir: `.next.nosync/${sub}` };
}
