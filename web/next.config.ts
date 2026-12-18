import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // unpdf ve stellar-sdk sunucu tarafında Node paketleri olarak kalsın
  serverExternalPackages: ["unpdf", "@stellar/stellar-sdk"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
