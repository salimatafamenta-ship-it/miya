import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Photos / PDF d'ordonnances envoyés aux Server Actions
    serverActions: { bodySizeLimit: "10mb" },
  },
};

export default nextConfig;
