'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { IssueCertificateRequest } from '@cop/shared';
import { api } from '@/lib/api';
import { certName } from '@/lib/certificates';
import { PARTIES } from '@/lib/session';
import { useProduct } from '@/lib/ProductContext';
import { useRulebook } from '@/lib/useRulebook';
import { zodFormErrors } from '@/lib/forms';
import { DataTable } from '@/components/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { RoleGate } from '@/components/RoleGate';
import { StatusBadge } from '@/components/StatusBadge';
import { useSession } from '@/components/useSession';
import { Button, Card, EmptyState, ErrorText, Field, Input, LinkButton, LoadingState, Select, Tx } from '@/components/ui';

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

/** Exporters that can hold a certificate (simulated parties). */
const EXPORTERS = PARTIES.filter((p) => p.role === 'exporter').map((p) => ({ id: p.partyId, name: p.label.replace(/^Exporter:\s*/, '') }));

const SCOPE_TEXT = { exporter: 'Covers the exporter', consignment: 'Covers one export batch' } as const;

const kb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1000)).toLocaleString()} KB`;

export default function CertIssuerPage() {
  const session = useSession();
  const { product } = useProduct();
  const rulebook = useRulebook();
  const issuerRole = PARTIES.find((party) => party.partyId === session?.partyId)?.issuerRole;
  const allRequirements = rulebook.data?.requiredCertificates ?? [];
  // Every certificate type in the rulebook, with the requirement it belongs to. Only this issuer's types are selectable.
  const typeOptions = allRequirements.flatMap((r) => r.anyOf.map((t) => ({ type: t as string, requirement: r, mine: r.issuerRole === issuerRole })));
  const myTypes = typeOptions.filter((o) => o.mine).map((o) => o.type);
  const [selectedType, setSelectedType] = useState<string>('');
  const type = myTypes.includes(selectedType) ? selectedType : myTypes[0] ?? '';
  const requirement = typeOptions.find((o) => o.mine && o.type === type)?.requirement;
  const isConsignment = requirement?.scope === 'consignment';
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['certs', session?.partyId], queryFn: api.issuedCertificates, enabled: !!session });
  const [file, setFile] = useState<File | null>(null);
  const fileError = file && file.size > MAX_PDF_BYTES ? 'PDF must be 5 MB or smaller' : undefined;

  const resolver = useMemo(() => zodResolver(formSchema(!!isConsignment), zodFormErrors), [isConsignment]);
  const { register: field, handleSubmit, formState: { errors } } = useForm<CertForm>({
    resolver,
    defaultValues: { holderId: EXPORTERS[0]?.id ?? 'EXP-SIM-01', batchId: 'CC-2026-001', validFrom: '2026-01-01', validUntil: '2027-12-31' },
  });

  const issue = useMutation({
    mutationFn: async (f: CertForm) => {
      const fields = IssueFields.parse({
        type, holderId: f.holderId.trim(), product,
        scope: isConsignment ? { kind: 'consignment', batchId: f.batchId } : { kind: 'exporter' },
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
  const issuerId = session?.partyId ?? 'your key';

  return (
    <RoleGate roles={['cert_issuer']}>
      <div className="space-y-5">
        <PageHeader title="Issue a certificate"
          description="The document is fingerprinted and signed with your key, and the fingerprint is published on Cardano." />

        <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
          <Card>
            <form onSubmit={submit} noValidate className="space-y-4">
              <fieldset>
                <legend className="mb-1 text-xs font-medium text-ink-2">Certificate type</legend>
                {rulebook.isLoading ? <LoadingState label="Loading the rulebook…" /> : (
                  <div role="radiogroup" className="grid gap-3 sm:grid-cols-2">
                    {typeOptions.map((o) => {
                      const checked = o.mine && o.type === type;
                      return (
                        <label key={o.type}
                          className={`rounded-lg border px-3 py-2.5 text-sm transition ${o.mine ? 'cursor-pointer bg-white' : 'cursor-not-allowed bg-paper text-muted'} ${checked ? 'border-ink ring-1 ring-ink' : 'border-line'} has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-quill`}>
                          <input type="radio" name="cert-type" value={o.type} checked={checked} disabled={!o.mine}
                            onChange={() => setSelectedType(o.type)} className="sr-only" />
                          <span className={`block font-semibold ${o.mine ? 'text-ink' : ''}`}>{certName(o.type)}</span>
                          <span className="block text-xs text-muted">
                            {o.mine ? SCOPE_TEXT[o.requirement.scope] : `Issued by the ${o.requirement.issuerRole.toUpperCase()} role`}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </fieldset>

              <div className="grid gap-4 sm:grid-cols-2">
                {/* Without the batch field the holder gets its own row, so the two dates stay side by side. */}
                <div className={isConsignment ? '' : 'sm:col-span-2'}>
                  <Field label="Exporter (holder)" error={errors.holderId?.message}>
                    <Select data-testid="cert-holder-input" {...field('holderId')}>
                      {EXPORTERS.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.id}</option>)}
                    </Select>
                  </Field>
                </div>
                {isConsignment && (
                  <Field label="Batch this inspection covers" hint="The exporter uses the same batch ID" error={errors.batchId?.message}>
                    <Input data-testid="cert-batch-input" autoComplete="off" {...field('batchId')} />
                  </Field>
                )}
                <Field label="Valid from" error={errors.validFrom?.message}><Input data-testid="cert-valid-from-input" type="date" {...field('validFrom')} /></Field>
                <Field label="Valid until" error={errors.validUntil?.message}><Input data-testid="cert-valid-until-input" type="date" {...field('validUntil')} /></Field>
              </div>

              <div>
                <p className="mb-1 text-xs font-medium text-ink-2">Certificate document (PDF)</p>
                <label className={`flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed px-3 py-4 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-quill ${fileError ? 'border-chili bg-chili-soft/40' : 'border-line bg-paper hover:border-ink'}`}>
                  <input data-testid="cert-file-input" type="file" accept="application/pdf" className="sr-only"
                    aria-invalid={fileError ? true : undefined} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                  {file
                    ? <span className="text-ink-2">{file.name} · {kb(file.size)} · <span className="font-semibold text-ink underline">Replace</span></span>
                    : <span className="text-muted">Choose a PDF, or leave empty to use a generated demo PDF</span>}
                </label>
                {fileError && <p className="mt-1 text-xs font-medium text-chili"><span aria-hidden>✕ </span>{fileError}</p>}
              </div>

              <div className="flex justify-end border-t border-line pt-4">
                <Button data-testid="cert-submit" type="submit" variant="publish" disabled={issue.isPending || !requirement}>
                  {issue.isPending ? 'Publishing fingerprint…' : 'Sign and publish'}
                </Button>
              </div>
              {!rulebook.isLoading && !requirement && (
                <p className="text-sm text-muted">This organisation does not issue any certificate the rulebook asks for.</p>
              )}
              {issue.data && (
                <p data-testid="cert-issue-status" role="status" className="rounded-lg bg-leaf-soft px-3 py-2 text-sm text-leaf">
                  <span aria-hidden>✓ </span>Issued {issue.data.certId}. Fingerprint on Cardano.
                </p>
              )}
              <ErrorText error={issue.error} />
            </form>
          </Card>

          <section className="h-fit rounded-[10px] border border-line bg-white p-[18px]">
            <h2 className="font-display text-base font-semibold text-ink">What gets published</h2>
            <ul className="mt-3 space-y-1.5 text-sm text-ink-2">
              <li><span aria-hidden className="text-leaf">✓ </span>Certificate ID, type, holder, product, dates</li>
              <li><span aria-hidden className="text-leaf">✓ </span>Fingerprint of the PDF</li>
              <li><span aria-hidden className="text-leaf">✓ </span>Fingerprint of the fields, signed by {issuerId}</li>
            </ul>
            <p className="mt-3 text-xs text-muted">The PDF itself stays with the issuer and the exporter.</p>
          </section>
        </div>

        <Card title="Issued certificates">
          {list.isLoading ? (
            <LoadingState label="Loading certificates…" />
          ) : list.error ? (
            <ErrorText error={list.error} />
          ) : list.data && list.data.length > 0 ? (
            <DataTable caption="Issued certificates" columns={[
              { label: 'Certificate' }, { label: 'Type' }, { label: 'Holder' }, { label: 'Covers' },
              { label: 'Valid until' }, { label: 'Cardano' }, { label: 'Status' }, { label: <span className="sr-only">Actions</span> },
            ]}>
              {list.data.map((c) => (
                <tr key={c.certId} data-testid={`cert-row-${c.certId}`}>
                  <td className="font-semibold">{c.certId}</td>
                  <td>{certName(c.type)}</td>
                  <td>{c.holderId}</td>
                  <td>{c.scope.kind === 'consignment' ? c.scope.batchId : 'Exporter'}</td>
                  <td className="whitespace-nowrap">{c.validUntil}</td>
                  <td><Tx id={c.cardanoTx} /></td>
                  <td><StatusBadge value={c.status} /></td>
                  <td className="text-right">
                    {c.status === 'active' && (
                      <LinkButton data-testid={`cert-revoke-${c.certId}`} tone="danger" disabled={status.isPending}
                        onClick={() => status.mutate({ id: c.certId, st: 'revoked' })} aria-label={`Revoke ${c.certId}`}>
                        Revoke
                      </LinkButton>
                    )}
                  </td>
                </tr>
              ))}
            </DataTable>
          ) : (
            <EmptyState message='Nothing issued yet. If issuing fails with ISSUER_UNKNOWN, run "Create issuers" in the demo console.' />
          )}
          <ErrorText error={status.error ?? rulebook.error} />
        </Card>
      </div>
    </RoleGate>
  );
}
