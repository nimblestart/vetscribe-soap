import { useEffect, useMemo, useState } from 'react';
import { Copy, Check, Download, CheckCircle2, Circle } from 'lucide-react';
import type { Visit } from '../lib/types';
import { formatFullForAvimark } from '../lib/format';
import { exportUrl } from '../lib/api';

const inputCls =
  'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none ring-teal-600/20 placeholder:text-slate-400 focus:border-teal-400 focus:ring-4';

export function HandoffTab(props: {
  draft: Visit;
  onHandoffText: (text: string) => void;
  onCopy: (text: string, label: string) => Promise<void>;
  onMarkEntered: () => Promise<void>;
  onEnteredBy: (name: string) => void;
  busy: string | null;
}) {
  const { draft, onHandoffText, onCopy, onMarkEntered, onEnteredBy, busy } = props;
  const [copied, setCopied] = useState(false);

  const generated = useMemo(() => formatFullForAvimark(draft), [draft]);
  const text = draft.handoffText?.trim() ? draft.handoffText : generated;

  // If there's generated content but no saved handoff text, keep editor seeded by showing generated.
  useEffect(() => {
    // no-op; we just render `text`
  }, [generated]);

  const doCopy = async () => {
    await onCopy(text, 'SOAP note');
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="space-y-4">
      <div className="no-print rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">AVImark handoff note</h3>
            <p className="mt-1 text-sm text-slate-600">Review/edit, then copy into AVImark.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={doCopy}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"
            >
              {copied ? <Check size={16} /> : <Copy size={16} />}
              {copied ? 'Copied' : 'Copy note'}
            </button>
            <a
              href={exportUrl(draft.id)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download size={16} /> Download
            </a>
          </div>
        </div>

        <div className="mt-4">
          <textarea
            className={`${inputCls} min-h-[420px] font-[ui-monospace,SFMono-Regular,Menlo,monospace] text-[12px] leading-relaxed`}
            value={text}
            onChange={(e) => onHandoffText(e.target.value)}
            placeholder="SOAP note will appear here after you generate it. You can also type/paste directly."
          />
          {!draft.handoffText?.trim() && generated.trim() && (
            <p className="mt-2 text-[11px] text-slate-500">Showing the generated note. Any edit you make here will be saved as the handoff note.</p>
          )}
        </div>

        <div className="mt-4 flex flex-col gap-3 border-t border-slate-200 pt-4 sm:flex-row sm:items-end sm:justify-between">
          <label className="block w-full sm:max-w-xs">
            <span className="mb-1 block text-xs font-medium text-slate-600">Entered by</span>
            <input
              className={inputCls}
              value={draft.enteredBy}
              onChange={(e) => onEnteredBy(e.target.value)}
              placeholder="Initials/name"
            />
          </label>
          <div className="flex items-center gap-3">
            {draft.status === 'entered' && draft.enteredAt && (
              <span className="text-xs text-emerald-700">Entered {new Date(draft.enteredAt).toLocaleString()}</span>
            )}
            <button
              onClick={onMarkEntered}
              disabled={!!busy}
              className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold shadow-sm disabled:opacity-50 ${draft.status === 'entered' ? 'border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100' : 'bg-emerald-600 text-white hover:bg-emerald-700'}`}
            >
              {draft.status === 'entered' ? <CheckCircle2 size={16} /> : <Circle size={16} />}
              {draft.status === 'entered' ? 'Entered (undo)' : 'Mark entered in AVImark'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
