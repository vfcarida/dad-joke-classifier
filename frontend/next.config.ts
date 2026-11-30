import path from "node:path";
import type { NextConfig } from "next";

// The repo root holds contracts/ (types + seed fixtures) that both routes import.
const repoRoot = path.resolve(process.cwd(), "..");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  turbopack: { root: repoRoot },
  outputFileTracingRoot: repoRoot,
  // Let the Fire TV (Silk on the LAN) load the dev server, e.g. ALLOWED_DEV_ORIGINS=192.168.1.20
  allowedDevOrigins: (process.env.ALLOWED_DEV_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
};

export default nextConfig;
