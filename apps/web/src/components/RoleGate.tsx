'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Role } from '@cop/shared';
import { useSession } from './useSession';

/** Shows children only for the right role; otherwise a link back to the role switcher. */
export function RoleGate({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const session = useSession();
  if (session === undefined) return null;
  if (!session || !roles.includes(session.role)) {
    return (
      <div className="rounded-xl border border-dashed border-stone-300 bg-white p-8 text-center text-sm text-stone-600">
        This screen is for: <b>{roles.join(', ')}</b>.{' '}
        <Link href="/" className="font-medium text-bark-600 underline">Switch role</Link>
      </div>
    );
  }
  return <>{children}</>;
}
