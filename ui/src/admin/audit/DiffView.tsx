import { useState } from 'react';
import { Checkbox } from '@/components/ui';
import { cx } from '@/lib/format';
import { diffValues, formatLeaf, KIND_LABEL, type DiffKind } from './diff';

const ROW: Record<DiffKind, string> = { added: 'bg-success/10', removed: 'bg-error/10', changed: 'bg-warning/10', same: '' };
const MARK: Record<DiffKind, string> = { added: '+', removed: '−', changed: '~', same: '' };

/** Before/after of an audit entry. Values are rendered as text only (React escapes them); nothing is redacted client-side. */
export function DiffView({ before, after }: { before: unknown; after: unknown }) {
  const [showSame, setShowSame] = useState(false);
  const all = diffValues(before, after);
  const shown = showSame ? all : all.filter((e) => e.kind !== 'same');
  const sameCount = all.length - all.filter((e) => e.kind !== 'same').length;
  if (all.length === 0) return <p className="text-text-muted">No recorded changes for this action.</p>;
  return (
    <div className="space-y-2">
      {sameCount > 0 && <Checkbox checked={showSame} onChange={(e) => setShowSame(e.target.checked)} label={`Show ${sameCount} unchanged ${sameCount === 1 ? 'field' : 'fields'}`} />}
      {shown.length === 0 ? <p className="text-text-muted">Nothing changed.</p> : (
        <div className="relative overflow-x-auto rounded-md border border-border">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Changes</caption>
            <thead className="bg-surface text-text-muted"><tr><th scope="col" className="px-3 py-2">Field</th><th scope="col" className="px-3 py-2">Before</th><th scope="col" className="px-3 py-2">After</th><th scope="col" className="px-3 py-2">Change</th></tr></thead>
            <tbody>
              {shown.map((e) => (
                <tr key={e.path} data-kind={e.kind} className={cx('border-t border-border align-top', ROW[e.kind])}>
                  <th scope="row" className="px-3 py-2 font-mono font-medium">{e.path}</th>
                  <td className={cx('whitespace-pre-wrap break-words px-3 py-2 font-mono', e.kind === 'removed' || e.kind === 'changed' ? 'text-error line-through decoration-1' : 'text-text-muted')}>{e.kind === 'added' ? '' : formatLeaf(e.before)}</td>
                  <td className={cx('whitespace-pre-wrap break-words px-3 py-2 font-mono', e.kind === 'added' || e.kind === 'changed' ? 'text-success' : 'text-text-muted')}>{e.kind === 'removed' ? '' : formatLeaf(e.after)}</td>
                  <td className="whitespace-nowrap px-3 py-2"><span aria-hidden="true">{MARK[e.kind]} </span>{KIND_LABEL[e.kind]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
