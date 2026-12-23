import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Version du site (commit déployé), gravée à la construction : comparée à celle des robots (Robots et versions)
  env: { VERSION_SITE: process.env.VERCEL_GIT_COMMIT_SHA ?? "" },
  // Captures du guide : lues à la demande par app/espace/guide/image, jamais publiques
  outputFileTracingIncludes: { "/espace/guide/image/[nom]": ["./guide-captures/*.webp"] },
  devIndicators: false, // Les aperçus UX ne doivent pas recouvrir les raccourcis mobiles.
  experimental: {
    // Photos / PDF d'ordonnances envoyés aux Server Actions
    serverActions: { bodySizeLimit: "10mb" },
  },
};

export default nextConfig;
