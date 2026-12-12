/** @type {import('next').NextConfig} */
const publicApiUrl = process.env.NEXT_PUBLIC_API_URL?.trim();
const isHostedBuild = Boolean(process.env.VERCEL || process.env.NETLIFY);

if (isHostedBuild) {
  if (!publicApiUrl) {
    throw new Error(
      'NEXT_PUBLIC_API_URL is required for hosted builds. Add it in Vercel -> Project -> Settings -> Environment Variables for Production (and Preview), then redeploy.'
    );
  }

  if (/^https?:\/\/(localhost|127\.0\.0\.1)(?::\d+)?\/?$/i.test(publicApiUrl)) {
    throw new Error(
      `NEXT_PUBLIC_API_URL points to localhost (${publicApiUrl}). Use your public Render backend URL instead.`
    );
  }

  console.log(`[build] API base URL: ${publicApiUrl.replace(/\/+$/, '')}`);
}

const nextConfig = {
  eslint: {
    ignoreDuringBuilds: true,
  },
  images: { unoptimized: true },
  swcMinify: false,
};

module.exports = nextConfig;
