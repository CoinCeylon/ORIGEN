'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { api } from '@/lib/api';
import { Button, EmptyState, ErrorText, LoadingState, focusRing } from '@/components/ui';

function messageTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** Simulated basic phone. The grower confirms or rejects each delivery by SMS reply. */
export default function SmsPage() {
  const phone = decodeURIComponent(useParams<{ phone: string }>().phone);
  const qc = useQueryClient();
  const messages = useQuery({ queryKey: ['sms', phone], queryFn: () => api.sms(phone), refetchInterval: 1500 });
  const reply = useMutation({
    mutationFn: (body: string) => api.smsReply(phone, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['sms', phone] }),
  });

  return (
    <main className="mx-auto w-full max-w-sm space-y-4">
      <header className="text-center">
        <p className="text-xs font-medium uppercase tracking-wide text-bark-600">Ceylon Origin Proof · demo</p>
        <h1 className="mt-1 text-2xl font-semibold text-bark-800">Grower phone</h1>
        <p className="mt-1 text-sm text-stone-600">Confirm the delivery by replying 1, or reply 2 if something is wrong.</p>
      </header>

      <section aria-label="Simulated SMS phone" className="overflow-hidden rounded-[2rem] border-[10px] border-ink bg-paper shadow-lg">
        <header className="bg-ink px-4 pb-4 pt-2 text-center text-white">
          <div aria-hidden className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-white/40" />
          <p className="text-sm font-semibold">Messages</p>
          <p className="mt-0.5 text-xs text-white/70">{phone}</p>
        </header>

        <div data-testid="sms-messages" aria-live="polite" className="flex h-[440px] flex-col gap-3 overflow-y-auto bg-[#F4F1EA] p-4">
          {messages.isLoading ? (
            <div className="m-auto"><LoadingState label="Loading messages…" /></div>
          ) : messages.error ? (
            <ErrorText error={messages.error} />
          ) : messages.data && messages.data.length > 0 ? (
            messages.data.map((message) => {
              const growerReply = message.direction === 'in';
              return (
                <div key={message.id} className={`flex flex-col ${growerReply ? 'items-end' : 'items-start'}`}>
                  <div className={`max-w-[84%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm shadow-sm ${growerReply ? 'rounded-br-md bg-ink text-white' : 'rounded-bl-md border border-stone-200 bg-white text-stone-800'}`}>
                    {message.body}
                  </div>
                  <time dateTime={message.createdAt} className="mt-1 px-1 text-[10px] text-stone-500">{messageTime(message.createdAt)}</time>
                </div>
              );
            })
          ) : (
            <div className="m-auto"><EmptyState message="No messages yet." /></div>
          )}
        </div>

        <div className="space-y-3 border-t border-stone-200 bg-white p-4">
          <p className="text-center text-xs text-stone-500">Your reply controls whether this delivery is recorded.</p>
          <Button
            type="button"
            data-testid="sms-reply-confirm"
            disabled={reply.isPending}
            onClick={() => reply.mutate('1')}
            className={`w-full bg-leaf-600 hover:bg-leaf-700 ${focusRing}`}
          >
            ✓ Reply 1, confirm
          </Button>
          <Button
            type="button"
            data-testid="sms-reply-reject"
            disabled={reply.isPending}
            onClick={() => reply.mutate('2')}
            variant="ghost"
            className={`w-full ${focusRing}`}
          >
            ✕ Reply 2, wrong
          </Button>
          <ErrorText error={reply.error} />
        </div>
      </section>
    </main>
  );
}
