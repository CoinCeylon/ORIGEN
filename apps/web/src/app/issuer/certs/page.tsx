'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { IssueCertificateRequest } from '@cop/shared';
import { api } from '@/lib/api';
import { zodFormErrors } from '@/lib/forms';
import { RoleGate } from '@/components/RoleGate';
import { useSession } from '@/components/useSession';
import { Badge, Button, Card, EmptyState, ErrorText, Field, Input, LinkButton, LoadingState, Tx, focusRing } from '@/components/ui';

/** The backend's multipart limit for the certificate PDF. */
const MAX_PDF_BYTES = 5_000_000;

/** The request fields; the PDF itself travels as a separate multipart file part. */
const IssueFields = IssueCertificateRequest.omit({ documentBase64: true });

/**
 * The fields people type, taken from the shared request schema. type, product and scope are filled in on
 * submit, and the full set of fields is re-parsed with IssueFields before it is sent.
 */
const formSchema = (consignment: boolean) =>
  IssueCertificateRequest.pick({ holderId: true, validFrom: true, validUntil: true })
    .extend({ batchId: z.string().trim() })
    .superRefine((v, ctx) => {
      if (consignment && !v.batchId) ctx.addIssue({ code: 'custom', path: ['batchId'], message: 'Required for an inspection certificate' });
      if (v.validFrom && v.validUntil && v.validUntil < v.validFrom) ctx.addIssue({ code: 'custom', path: ['validUntil'], message: 'Must be on or after Valid from' });
    });
type CertForm = z.infer<ReturnType<typeof formSchema>>;

export default function CertIssuerPage() {
  const session = useSession();
  const isSlsi = session?.partyId.startsWith('SLSI');
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['certs', session?.partyId], queryFn: api.issuedCertificates, enabled: !!session });
  const [file, setFile] = useState<File | null>(null);
  const fileError = file && file.size > MAX_PDF_BYTES ? 'PDF must be 5 MB or smaller' : undefined;

  const resolver = useMemo(() => zodResolver(formSchema(!!isSlsi), zodFormErrors), [isSlsi]);
  const { register: field, handleSubmit, formState: { errors } } = useForm<CertForm>({
    resolver,
    defaultValues: { holderId: 'EXP-SIM-01', batchId: 'CC-2026-001', validFrom: '2026-01-01', validUntil: '2027-12-31' },
  });

  const issue = useMutation({
    mutationFn: async (f: CertForm) => {
      const fields = IssueFields.parse({
        type: isSlsi ? 'slsi-inspection' : 'pcc-mark', holderId: f.holderId.trim(), product: 'cinnamon',
        scope: isSlsi ? { kind: 'consignment', batchId: f.batchId } : { kind: 'exporter' },
        validFrom: f.validFrom, validUntil: f.validUntil,
      });
      const form = new FormData();
      form.append('type', fields.type);
      form.append('holderId', fields.holderId);
      form.append('product', fields.product);
      form.append('scope', JSON.stringify(fields.scope));
      form.append('validFrom', fields.validFrom);
      form.append('validUntil', fields.validUntil);
      const pdf = file ?? new Blob([`%PDF-1.4 demo certificate ${Date.now()}`], { type: 'application/pdf' });
      form.append('file', pdf, file?.name ?? 'certificate.pdf');
      return api.issueCertificate(form);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['certs'] }),
  });
  const status = useMutation({
    mutationFn: ({ id, st }: { id: string; st: string }) => api.setCertificateStatus(id, st),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['certs'] }),
  });

  const submit = handleSubmit((f) => { if (!fileError) issue.mutate(f); });

  return (
    <RoleGate roles={['cert_issuer']}>
      <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
        <Card title={isSlsi ? 'Issue an SLSI inspection certificate' : 'Issue a Pure Ceylon Cinnamon mark'}>
          <form onSubmit={submit} noValidate className="space-y-3">
            <Field label="Holder (exporter)" error={errors.holderId?.message}><Input data-testid="cert-holder-input" autoComplete="off" {...field('holderId')} /></Field>
            {isSlsi && (
              <Field label="Consignment (batch ID)" hint="Inspection applies to this batch only" error={errors.batchId?.message}>
                <Input data-testid="cert-batch-input" autoComplete="off" {...field('batchId')} />
              </Field>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Valid from" error={errors.validFrom?.message}><Input data-testid="cert-valid-from-input" type="date" {...field('validFrom')} /></Field>
              <Field label="Valid until" error={errors.validUntil?.message}><Input data-testid="cert-valid-until-input" type="date" {...field('validUntil')} /></Field>
            </div>
            <Field label="Certificate PDF" hint="Optional: a demo PDF is generated if empty" error={fileError}>
              <input data-testid="cert-file-input" type="file" accept="application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className={`rounded text-sm ${focusRing}`} />
            </Field>
            <Button data-testid="cert-submit" type="submit" disabled={issue.isPending} className="w-full">
              {issue.isPending ? 'Publishing fingerprint…' : 'Sign and publish fingerprint'}
            </Button>
            {issue.data && <p data-testid="cert-issue-status" role="status" className="rounded-lg bg-leaf-50 px-3 py-2 text-sm text-leaf-700">Issued {issue.data.certId}. Fingerprint on Cardano.</p>}
            <ErrorText error={issue.error} />
          </form>
        </Card>
        <Card title="Certificates issued">
          {list.isLoading ? (
            <LoadingState label="Loading certificates…" />
          ) : list.error ? (
            <ErrorText error={list.error} />
          ) : list.data && list.data.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase text-stone-500">
                  <tr><th className="py-2">ID</th><th>Holder</th><th>Scope</th><th>Valid</th><th>Cardano</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {list.data.map((c) => (
                    <tr key={c.certId} data-testid={`cert-row-${c.certId}`}>
                      <td className="py-2 font-mono">{c.certId}</td>
                      <td>{c.holderId}</td>
                      <td>{c.scope.kind === 'consignment' ? c.scope.batchId : 'exporter'}</td>
                      <td className="whitespace-nowrap text-xs">{c.validFrom} → {c.validUntil}</td>
                      <td><Tx id={c.cardanoTx} /></td>
                      <td><Badge value={c.status} /></td>
                      <td>{c.status === 'active' && <LinkButton data-testid={`cert-revoke-${c.certId}`} tone="danger" disabled={status.isPending} onClick={() => status.mutate({ id: c.certId, st: 'revoked' })} aria-label={`Revoke ${c.certId}`}>revoke</LinkButton>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState message='Nothing issued yet. If issuing fails with ISSUER_UNKNOWN, run "Create demo issuers" on the home page.' />
          )}
          <ErrorText error={status.error} />
        </Card>
      </div>
    </RoleGate>
  );
}
