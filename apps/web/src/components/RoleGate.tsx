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
      <div className="rounded-[10px] border border-dashed border-line bg-white p-8 text-center text-sm text-muted">
        This screen is for: <b>{roles.join(', ')}</b>.{' '}
        <Link href="/demo" className="font-semibold text-ink underline decoration-quill underline-offset-2">Switch role</Link>
      </div>
    );
  }
  return <>{children}</>;
}
