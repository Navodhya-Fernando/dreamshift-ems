import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  experimental: {
    // Import only the icons each page uses instead of whole icon libraries.
    optimizePackageImports: ["lucide-react", "@hugeicons/core-free-icons", "@hugeicons/react"],
  },
};

export default nextConfig;
