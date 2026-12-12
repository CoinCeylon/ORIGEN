'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { api } from '@/lib/api';

/** Simulated phone. No login: in real life this is the grower's own phone. */
export default function SmsPage() {
  const phone = decodeURIComponent(useParams<{ phone: string }>().phone);
  const qc = useQueryClient();
  const messages = useQuery({ queryKey: ['sms', phone], queryFn: () => api.sms(phone), refetchInterval: 1500 });
  const reply = useMutation({
    mutationFn: (body: string) => api.smsReply(phone, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['sms', phone] }),
  });

  return (
    <div className="mx-auto w-full max-w-sm">
      <div className="overflow-hidden rounded-[2rem] border-8 border-stone-800 bg-stone-100 shadow-xl">
        <div className="bg-stone-800 px-4 pb-3 pt-1 text-center text-sm text-white">{phone}</div>
        <div data-testid="sms-messages" className="flex h-[440px] flex-col gap-2 overflow-y-auto p-3">
          {messages.data?.map((m) => (
            <div key={m.id} className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm ${m.direction === 'out' ? 'self-start bg-white text-stone-800' : 'self-end bg-leaf-600 text-white'}`}>
              {m.body}
            </div>
          ))}
          {messages.data?.length === 0 && <p className="m-auto text-sm text-stone-500">No messages yet.</p>}
        </div>
        <div className="flex gap-2 border-t border-stone-200 bg-white p-3">
          <button data-testid="sms-reply-confirm" onClick={() => reply.mutate('1')} className="flex-1 rounded-full bg-leaf-600 py-2 text-sm font-medium text-white">Reply 1 (confirm)</button>
          <button data-testid="sms-reply-reject" onClick={() => reply.mutate('2')} className="flex-1 rounded-full bg-stone-200 py-2 text-sm font-medium text-stone-800">Reply 2 (reject)</button>
        </div>
      </div>
    </div>
  );
}
