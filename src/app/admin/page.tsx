'use client';

import dynamic from 'next/dynamic';
import { AuthRoute } from '@/components/RouteGuards';

const Admin = dynamic(() => import('@/views/Admin'), { ssr: false });

export default function Page() {
  return (
    <AuthRoute>
      <Admin />
    </AuthRoute>
  );
}
