/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The backend runs as its own service. In development the dashboard talks to
  // it through this rewrite so the browser sees one origin and no CORS dance.
  async rewrites() {
    const backend = process.env.BACKEND_URL || 'http://127.0.0.1:8000';
    return [{ source: '/api/:path*', destination: `${backend}/api/:path*` }];
  },
};
export default nextConfig;
