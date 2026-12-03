'use client';
import { useEffect, useState } from 'react';
import { getSession, type Session } from '@/lib/session';

/** undefined = not read yet (server render), null = logged out. */
export function useSession(): Session | null | undefined {
  const [s, setS] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    const read = () => setS(getSession());
    read();
    window.addEventListener('cop-session', read);
    return () => window.removeEventListener('cop-session', read);
  }, []);
  return s;
}
