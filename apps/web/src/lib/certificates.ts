/** Readable names for rulebook certificate types. Unknown types fall back to the raw id. */
const CERT_NAMES: Record<string, string> = {
  'gi-mark-licence': 'GI mark licence',
  'pcc-mark': 'PCC mark licence',
  'slsi-inspection': 'Consignment inspection',
};

export const certName = (type: string) => CERT_NAMES[type] ?? type.replace(/-/g, ' ');

/**
 * Display form of a check name. Certificate checks arrive as "<types> (<scope>)" or
 * "<types> (<scope>): <type> <certId>" (backend certificate-rules.ts); those become a readable
 * title plus the certificate id. Any other name is shown as it is.
 */
export function displayCheckName(name: string): { title: string; ref?: string } {
  const m = /^(.+?) \((exporter|consignment)\)(?:: (\S+) (\S+))?$/.exec(name);
  if (!m) return { title: name };
  const [, anyOf, , type, certId] = m;
  if (type) return { title: certName(type), ref: certId };
  return { title: anyOf!.split(' or ').map(certName).join(' or ') };
}
