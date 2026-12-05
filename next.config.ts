import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false, // Les aperçus UX ne doivent pas recouvrir les raccourcis mobiles.
  experimental: {
    // Photos / PDF d'ordonnances envoyés aux Server Actions
    serverActions: { bodySizeLimit: "10mb" },
  },
};

export default nextConfig;
