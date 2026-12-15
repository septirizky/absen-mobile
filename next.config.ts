import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  output: "standalone", // Wajib untuk Docker Multi-stage
  poweredByHeader: false, // Menghilangkan header X-Powered-By untuk keamanan
};
export default nextConfig;
