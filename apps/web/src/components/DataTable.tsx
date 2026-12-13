import type { ReactNode } from 'react';

export type Column = { label: ReactNode; align?: 'left' | 'right' | 'center'; className?: string };

const ALIGN = { left: 'text-left', right: 'text-right', center: 'text-center' };

/**
 * Simple styled table: muted header row, line dividers. Rows are passed as <tr> children so pages keep
 * full control of cells and test ids.
 */
export function DataTable({ columns, children, caption }: { columns: Column[]; children: ReactNode; caption?: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm [&_td]:px-2 [&_td]:py-2.5 [&_td]:align-middle [&_tbody_tr]:border-t [&_tbody_tr]:border-line">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr className="border-b-2 border-line">
            {columns.map((c, i) => (
              <th key={i} scope="col" className={`px-2 pb-2 text-xs font-medium text-muted ${ALIGN[c.align ?? 'left']} ${c.className ?? ''}`}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
