import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [{ protocol: 'https', hostname: 'wiki.qidi3d.com' }],
  },
};

export default nextConfig;
