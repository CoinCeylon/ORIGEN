'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { RoleGate } from '@/components/RoleGate';
import { useSession } from '@/components/useSession';
import { Badge, Button, Card, ErrorText, Field, Input, Tx } from '@/components/ui';

async function toBase64(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export default function CertIssuerPage() {
  const session = useSession();
  const isSlsi = session?.partyId.startsWith('SLSI');
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['certs', session?.partyId], queryFn: api.issuedCertificates, enabled: !!session });
  const [holderId, setHolder] = useState('EXP-SIM-01');
  const [batchId, setBatchId] = useState('CC-2026-001');
  const [validFrom, setFrom] = useState('2026-01-01');
  const [validUntil, setUntil] = useState('2027-12-31');
  const [file, setFile] = useState<File | null>(null);

  const issue = useMutation({
    mutationFn: async () => api.issueCertificate({
      type: isSlsi ? 'slsi-inspection' : 'pcc-mark', holderId, product: 'cinnamon',
      scope: isSlsi ? { kind: 'consignment', batchId } : { kind: 'exporter' }, validFrom, validUntil,
      documentBase64: file ? await toBase64(file) : btoa(`%PDF-1.4 demo certificate ${Date.now()}`),
    }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['certs'] }),
  });
  const status = useMutation({
    mutationFn: ({ id, st }: { id: string; st: string }) => api.setCertificateStatus(id, st),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['certs'] }),
  });

  const submit = (e: FormEvent) => { e.preventDefault(); issue.mutate(); };

  return (
    <RoleGate roles={['cert_issuer']}>
      <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
        <Card title={isSlsi ? 'Issue an SLSI inspection certificate' : 'Issue a Pure Ceylon Cinnamon mark'}>
          <form onSubmit={submit} className="space-y-3">
            <Field label="Holder (exporter)"><Input value={holderId} onChange={(e) => setHolder(e.target.value)} /></Field>
            {isSlsi && <Field label="Consignment (batch ID)" hint="Inspection applies to this batch only"><Input value={batchId} onChange={(e) => setBatchId(e.target.value)} /></Field>}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Valid from"><Input type="date" value={validFrom} onChange={(e) => setFrom(e.target.value)} /></Field>
              <Field label="Valid until"><Input type="date" value={validUntil} onChange={(e) => setUntil(e.target.value)} /></Field>
            </div>
            <Field label="Certificate PDF" hint="Optional: a demo PDF is generated if empty">
              <input type="file" accept="application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-sm" />
            </Field>
            <Button type="submit" disabled={issue.isPending} className="w-full">Sign and publish fingerprint</Button>
            {issue.data && <p className="rounded-lg bg-leaf-50 px-3 py-2 text-sm text-leaf-700">Issued {issue.data.certId}. Fingerprint on Cardano.</p>}
            <ErrorText error={issue.error} />
          </form>
        </Card>
        <Card title="Certificates issued">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase text-stone-500">
              <tr><th className="py-2">ID</th><th>Holder</th><th>Scope</th><th>Valid</th><th>Cardano</th><th>Status</th><th /></tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {list.data?.map((c) => (
                <tr key={c.certId}>
                  <td className="py-2 font-mono">{c.certId}</td>
                  <td>{c.holderId}</td>
                  <td>{c.scope.kind === 'consignment' ? c.scope.batchId : 'exporter'}</td>
                  <td className="whitespace-nowrap text-xs">{c.validFrom} → {c.validUntil}</td>
                  <td><Tx id={c.cardanoTx} /></td>
                  <td><Badge value={c.status} /></td>
                  <td>{c.status === 'active' && <button onClick={() => status.mutate({ id: c.certId, st: 'revoked' })} className="text-xs text-red-700 underline">revoke</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.data?.length === 0 && <p className="py-6 text-center text-sm text-stone-500">Nothing issued yet. If issuing fails with ISSUER_UNKNOWN, run "Create demo issuers" on the home page.</p>}
          <ErrorText error={list.error ?? status.error} />
        </Card>
      </div>
    </RoleGate>
  );
}
