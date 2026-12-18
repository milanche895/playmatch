/** @type {import('next').NextConfig} */
const nextConfig = {
  // react-leaflet 4.x creates the map in a ref callback; React 19 StrictMode (dev only)
  // double-invokes it and throws "Map container is already initialized".
  reactStrictMode: false,
  transpilePackages: ['@mui/material', '@mui/system', '@mui/icons-material'],
  // Keep Node-only server deps out of the Vercel function bundle.
  serverExternalPackages: [
    'mongoose',
    'bcryptjs',
    'web-push',
    'jsonwebtoken',
    'passport',
    'passport-google-oauth20',
    'passport-facebook',
    'multer',
    'cloudinary',
  ],
  // Pusher key and cluster are public by design; expose them to the browser
  // so only the server-side PUSHER_* variables need to be configured.
  env: {
    NEXT_PUBLIC_PUSHER_KEY: process.env.NEXT_PUBLIC_PUSHER_KEY || process.env.PUSHER_KEY || '',
    NEXT_PUBLIC_PUSHER_CLUSTER: process.env.NEXT_PUBLIC_PUSHER_CLUSTER || process.env.PUSHER_CLUSTER || '',
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'res.cloudinary.com' },
    ],
  },
};

module.exports = nextConfig;
