import React from 'react';
import { Copy, Check, RefreshCw, Loader2, Wand2, ChevronDown, ChevronUp } from 'lucide-react';
import type { Visit, SoapNote, SoapSectionKey } from '../lib/types';
import { formatSoapSection, formatFullForAvimark } from '../lib/format';

const inputCls = 'w-full rounded-[10px] border border-[#DFE7F0] bg-white px-3.5 py-2.5 text-sm text-[#172B45] outline-none transition placeholder:text-[#94A3B8] focus:border-[#008F83] focus:ring-4 focus:ring-[#008F83]/10';
const labelCls = 'mb-1 block text-xs font-medium text-[#64748B]';
const areaCls = `${inputCls} min-h-[84px] leading-relaxed`;

export function Field({ label, children, required }: { label: string; children: React.ReactNode; required?: boolean }) {
  return (
    <label className="block">
      <span className={labelCls}>{label}{required ? <span className="text-[#DC4545]"> *</span> : null}</span>
      {children}
    </label>
  );
}

type SectionKey = SoapSectionKey;

export function SoapTab(props: {
  draft: Visit;
  onSubjective: (patch: Partial<SoapNote['subjective']>) => void;
  onObjective: (patch: Partial<SoapNote['objective']>) => void;
  onAssessment: (index: number, patch: Partial<SoapNote['assessment'][number]>) => void;
  addAssessment: () => void;
  removeAssessment: (index: number) => void;
  onPlan: (index: number, patch: Partial<SoapNote['plan'][number]>) => void;
  addPlan: () => void;
  removePlan: (index: number) => void;
  onSoap: (patch: Partial<SoapNote>) => void;
  onGenerate: () => Promise<void>;
  onRegenerateSection: (section: SectionKey) => Promise<void>;
  onCopy: (text: string, label: string) => Promise<void>;
  onToggleTransfer: (section: SectionKey, value: boolean) => void;
  onMarkCompleted: () => Promise<void>;
  busy: string | null;
}) {
  const { draft, onSubjective, onObjective, onAssessment, addAssessment, removeAssessment, onPlan, addPlan, removePlan, onSoap, onGenerate, onRegenerateSection, onCopy, onToggleTransfer, onMarkCompleted, busy } = props;
  const s = draft.soap;
  const [copied, setCopied] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState<Record<SectionKey, boolean>>({ subjective: true, objective: true, assessment: true, plan: true });

  const copy = async (key: string, text: string, label: string) => {
    await onCopy(text, label);
    setCopied(key);
    window.setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
  };

  const allTransferred = draft.transfer.subjective && draft.transfer.objective && draft.transfer.assessment && draft.transfer.plan;
  const canGenerate = !!(draft.audioFile || draft.transcript.trim() || (draft.notes || '').trim());

  const hasContent = (section: SectionKey): boolean => {
    const so = s as any;
    if (section === 'subjective') return Object.values(so.subjective || {}).some((v: any) => String(v || '').trim());
    if (section === 'objective') return Object.values(so.objective || {}).some((v: any) => String(v || '').trim());
    if (section === 'assessment') return (so.assessment || []).some((a: any) => [a.problem, a.differentials, a.rationale].some((v: any) => String(v || '').trim()));
    return (so.plan || []).some((p: any) => [p.problem, p.diagnostics, p.treatments, p.medications, p.clientEducation, p.followUp].some((v: any) => String(v || '').trim())) || String(so.clientCommunication || '').trim() || String(so.followUpSummary || '').trim();
  };

  const SectionShell = ({ section, title, subtitle, accent, children }: { section: SectionKey; title: string; subtitle: string; accent: string; children: React.ReactNode }) => {
    const transferred = draft.transfer[section];
    const isBusy = busy === `regen-${section}`;
    const populated = hasContent(section);
    return (
      <section className="rounded-2xl border border-[#DFE7F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-[#EDF2F7]">
          <div className="flex items-start justify-between gap-3">
            <button type="button" onClick={() => setOpen((o) => ({ ...o, [section]: !o[section] }))} className="flex items-start gap-3 text-left min-w-0">
              <div className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-bold ${accent}`}>
                {section === 'subjective' ? 'S' : section === 'objective' ? 'O' : section === 'assessment' ? 'A' : 'P'}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-semibold text-[#172B45]">{title}</h3>
                  <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${populated ? 'bg-[#EAF9F7] text-[#0F6F68] ring-[#BFE7E2]' : 'bg-slate-50 text-slate-500 ring-slate-200'}`}>{populated ? 'Content' : 'Empty'}</span>
                  <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${transferred ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-slate-50 text-slate-600 ring-slate-200'}`}>{transferred ? 'Transferred' : 'Not transferred'}</span>
                </div>
                <p className="mt-0.5 text-sm text-[#64748B]">{subtitle}</p>
              </div>
            </button>
            <div className="flex items-center gap-1 shrink-0">
              <button type="button" onClick={() => void copy(section, formatSoapSection(section === 'subjective' ? 'S' : section === 'objective' ? 'O' : section === 'assessment' ? 'A' : 'P', draft), title)} className="inline-flex items-center gap-1.5 rounded-lg border border-[#DFE7F0] bg-white px-2.5 py-2 text-xs font-medium text-[#172B45] hover:bg-[#F5F8FC]">
                {copied === section ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />} {copied === section ? 'Copied' : 'Copy'}
              </button>
              <button type="button" onClick={() => setOpen((o) => ({ ...o, [section]: !o[section] }))} className="rounded-lg p-2 text-[#64748B] hover:bg-[#F5F8FC] hover:text-[#172B45]" aria-label={open[section] ? `Collapse ${title}` : `Expand ${title}`}>
                {open[section] ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
              </button>
            </div>
          </div>
        </div>
        {open[section] && (
          <div className="px-4 sm:px-5 py-4">
            {children}
            <div className="mt-4 flex flex-col gap-3 border-t border-[#EDF2F7] pt-4 sm:flex-row sm:items-center sm:justify-between">
              <label className="inline-flex items-center gap-2 text-sm text-[#334155]">
                <input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-[#008F83] focus:ring-[#008F83]" checked={transferred} onChange={(e) => onToggleTransfer(section, e.target.checked)} />
                <span>Marked as transferred to AVImark</span>
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => void onRegenerateSection(section)} disabled={!!busy || !canGenerate} className="inline-flex items-center gap-1.5 rounded-lg border border-[#DFE7F0] bg-white px-3 py-2 text-sm font-medium text-[#172B45] hover:bg-[#F5F8FC] disabled:opacity-50">
                  {isBusy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Regenerate section
                </button>
              </div>
            </div>
          </div>
        )}
      </section>
    );
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-[#DFE7F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-4 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-lg font-semibold text-[#172B45]">Generated SOAP Note</h3>
              <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset ${statusTone(draft.status)}`}>{statusLabel(draft.status)}</span>
            </div>
            <p className="mt-1 text-sm text-[#64748B]">Review and edit before copying into AVImark. You can copy the full note or individual sections.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => void onGenerate()} disabled={!!busy || !canGenerate} className="inline-flex items-center gap-2 rounded-lg border border-[#BFDCD8] bg-white px-3.5 py-2.5 text-sm font-medium text-[#0F6F68] hover:bg-[#F4FBFA] disabled:opacity-50">
              {busy === 'generate' ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />} Regenerate
            </button>
            <button onClick={() => void copy('all', formatFullForAvimark(draft), 'Complete SOAP note')} className="inline-flex items-center gap-2 rounded-lg bg-[#008F83] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#006F68] shadow-sm">
              {copied === 'all' ? <Check size={16} /> : <Copy size={16} />} {copied === 'all' ? 'Copied!' : 'Copy SOAP Note'}
            </button>
          </div>
        </div>
        {copied === 'all' && <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Complete SOAP note copied to clipboard.</div>}
      </div>

      <SectionShell section="subjective" title="Subjective" subtitle="History, complaint, and owner-reported context" accent="bg-[#EAF9F7] text-[#008F83]">
        <div className="space-y-3">
          <Field label="Chief complaint"><input className={inputCls} value={s.subjective.chiefComplaint} onChange={e => onSubjective({ chiefComplaint: e.target.value })} placeholder="Primary reason for visit" /></Field>
          <Field label="History / HPI"><textarea className={areaCls} value={s.subjective.history} onChange={e => onSubjective({ history: e.target.value })} placeholder="Duration, progression, appetite/thirst, V/D/C/S, urination/defecation, prior episodes..." /></Field>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Field label="Medications / preventives"><textarea className={`${inputCls} min-h-[80px]`} value={s.subjective.medications} onChange={e => onSubjective({ medications: e.target.value })} placeholder="Meds, supplements, preventives (dose/frequency if known)" /></Field>
            <div className="space-y-3">
              <Field label="Allergies"><input className={inputCls} value={s.subjective.allergies} onChange={e => onSubjective({ allergies: e.target.value })} placeholder="Drug/food/environmental or NKDA" /></Field>
              <Field label="Diet"><input className={inputCls} value={s.subjective.diet} onChange={e => onSubjective({ diet: e.target.value })} placeholder="Food, amount, treats" /></Field>
            </div>
          </div>
          <Field label="Environment / lifestyle"><input className={inputCls} value={s.subjective.environment} onChange={e => onSubjective({ environment: e.target.value })} placeholder="Indoor/outdoor, other pets, exposure risk" /></Field>
        </div>
      </SectionShell>

      <SectionShell section="objective" title="Objective" subtitle="Vitals, exam findings, and diagnostics" accent="bg-sky-50 text-sky-700">
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <Field label="Attitude / mentation"><input className={inputCls} value={s.objective.attitude} onChange={e => onObjective({ attitude: e.target.value })} placeholder="BAR, QAR..." /></Field>
            <Field label="Temperature"><input className={inputCls} value={s.objective.temperature} onChange={e => onObjective({ temperature: e.target.value })} placeholder="e.g. 101.2 F" /></Field>
            <Field label="Heart rate"><input className={inputCls} value={s.objective.heartRate} onChange={e => onObjective({ heartRate: e.target.value })} placeholder="e.g. 120 bpm" /></Field>
            <Field label="Resp. rate"><input className={inputCls} value={s.objective.respiratoryRate} onChange={e => onObjective({ respiratoryRate: e.target.value })} placeholder="e.g. 24 brpm" /></Field>
            <Field label="Weight"><input className={inputCls} value={s.objective.weight} onChange={e => onObjective({ weight: e.target.value })} placeholder="e.g. 12.4 kg" /></Field>
            <Field label="BCS"><input className={inputCls} value={s.objective.bcs} onChange={e => onObjective({ bcs: e.target.value })} placeholder="e.g. 5/9" /></Field>
            <Field label="MM / CRT"><input className={inputCls} value={s.objective.mmCrt} onChange={e => onObjective({ mmCrt: e.target.value })} placeholder="Pink, moist, <2s" /></Field>
            <Field label="Hydration"><input className={inputCls} value={s.objective.hydration} onChange={e => onObjective({ hydration: e.target.value })} placeholder="euhydrated / 5%..." /></Field>
            <Field label="Pain score"><input className={inputCls} value={s.objective.painScore} onChange={e => onObjective({ painScore: e.target.value })} placeholder="e.g. 0/4" /></Field>
          </div>
          <Field label="Physical exam (by system)"><textarea className={`${inputCls} min-h-[180px] leading-relaxed font-[ui-monospace,SFMono-Regular,Menlo,monospace] text-[13px]`} value={s.objective.physicalExam} onChange={e => onObjective({ physicalExam: e.target.value })} placeholder={"General: BAR, ambulatory\nEENT: ...\nCV: ...\nResp: ...\nAbd: ...\nMSK/Neuro: ...\nSkin/LN: ..."} /></Field>
          <Field label="Diagnostics / in-house results"><textarea className={`${inputCls} min-h-[80px]`} value={s.objective.diagnostics} onChange={e => onObjective({ diagnostics: e.target.value })} placeholder="4Dx, fecal, CBC/chem, UA, cytology, imaging findings..." /></Field>
        </div>
      </SectionShell>

      <SectionShell section="assessment" title="Assessment" subtitle="Problems, differentials, and clinical reasoning" accent="bg-violet-50 text-violet-700">
        <div className="space-y-3">
          {s.assessment.map((a, i) => (
            <div key={i} className="rounded-xl border border-[#EDF2F7] bg-[#FAFCFE] p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">Problem {i + 1}</span>
                {s.assessment.length > 1 && <button type="button" onClick={() => removeAssessment(i)} className="text-sm text-[#DC4545] hover:underline">Remove</button>}
              </div>
              <div className="space-y-3">
                <Field label="Problem / diagnosis"><input className={inputCls} value={a.problem} onChange={e => onAssessment(i, { problem: e.target.value })} placeholder="e.g. Acute vomiting" /></Field>
                <Field label="Differentials"><input className={inputCls} value={a.differentials} onChange={e => onAssessment(i, { differentials: e.target.value })} placeholder="e.g. dietary indiscretion, pancreatitis..." /></Field>
                <Field label="Rationale / evidence"><textarea className={`${inputCls} min-h-[72px]`} value={a.rationale} onChange={e => onAssessment(i, { rationale: e.target.value })} placeholder="Why this assessment fits; note uncertainty if present." /></Field>
              </div>
            </div>
          ))}
          <button type="button" onClick={addAssessment} className="inline-flex items-center gap-1.5 rounded-lg border border-[#DFE7F0] bg-white px-3 py-2 text-sm font-medium text-[#172B45] hover:bg-[#F5F8FC]">+ Add problem</button>
        </div>
      </SectionShell>

      <SectionShell section="plan" title="Plan" subtitle="Diagnostics, treatment, medications, and follow-up" accent="bg-amber-50 text-amber-800">
        <div className="space-y-3">
          {s.plan.map((p, i) => (
            <div key={i} className="rounded-xl border border-[#EDF2F7] bg-[#FAFCFE] p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">Plan {i + 1}</span>
                {s.plan.length > 1 && <button type="button" onClick={() => removePlan(i)} className="text-sm text-[#DC4545] hover:underline">Remove</button>}
              </div>
              <div className="space-y-3">
                <Field label="Problem (links to assessment)"><input className={inputCls} value={p.problem} onChange={e => onPlan(i, { problem: e.target.value })} placeholder="Problem this plan addresses" /></Field>
                <Field label="Diagnostics"><textarea className={`${inputCls} min-h-[68px]`} value={p.diagnostics} onChange={e => onPlan(i, { diagnostics: e.target.value })} placeholder="Tests recommended/performed" /></Field>
                <Field label="Treatments / procedures"><textarea className={`${inputCls} min-h-[68px]`} value={p.treatments} onChange={e => onPlan(i, { treatments: e.target.value })} placeholder="Treatments given, procedures" /></Field>
                <Field label="Medications / Rx (one per line)"><textarea className={`${inputCls} min-h-[90px] font-[ui-monospace,SFMono-Regular,Menlo,monospace] text-[13px]`} value={p.medications} onChange={e => onPlan(i, { medications: e.target.value })} placeholder="Drug name dose route frequency duration #qty" /></Field>
                <Field label="Client education"><textarea className={`${inputCls} min-h-[68px]`} value={p.clientEducation} onChange={e => onPlan(i, { clientEducation: e.target.value })} placeholder="Home care instructions discussed" /></Field>
                <Field label="Follow-up"><input className={inputCls} value={p.followUp} onChange={e => onPlan(i, { followUp: e.target.value })} placeholder="Recheck timing / ER precautions" /></Field>
              </div>
            </div>
          ))}
          <button type="button" onClick={addPlan} className="inline-flex items-center gap-1.5 rounded-lg border border-[#DFE7F0] bg-white px-3 py-2 text-sm font-medium text-[#172B45] hover:bg-[#F5F8FC]">+ Add plan item</button>
          <div className="grid grid-cols-1 gap-3 pt-1">
            <Field label="Client communication"><textarea className={`${inputCls} min-h-[72px]`} value={s.clientCommunication} onChange={e => onSoap({ clientCommunication: e.target.value })} placeholder="What was discussed/agreed with owner; consent/declines." /></Field>
            <Field label="Follow-up summary (for AVImark reminder)"><input className={inputCls} value={s.followUpSummary} onChange={e => onSoap({ followUpSummary: e.target.value })} placeholder="Concise follow-up line" /></Field>
          </div>
        </div>
      </SectionShell>

      <div className="rounded-2xl border border-[#DFE7F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h4 className="text-sm font-semibold text-[#172B45]">Visit completion</h4>
            <p className="mt-1 text-sm text-[#64748B]">{allTransferred ? 'All sections marked transferred. You can mark this visit completed.' : 'Mark each section as transferred after you paste it into AVImark. All four must be confirmed before completing.'}</p>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-sm text-[#64748B]">{['S','O','A','P'].filter((_,i)=> [draft.transfer.subjective,draft.transfer.objective,draft.transfer.assessment,draft.transfer.plan][i]).length}/4 transferred</span>
            <button type="button" onClick={() => void onMarkCompleted()} disabled={!!busy || !allTransferred} className="inline-flex items-center gap-2 rounded-lg bg-[#16A085] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#128C75] disabled:cursor-not-allowed disabled:opacity-50">
              {draft.status === 'completed' ? 'Completed' : 'Mark visit completed'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function statusLabel(status: Visit['status']): string {
  switch (status) {
    case 'draft': return 'Draft';
    case 'transcribed': return 'Transcribed';
    case 'soap_ready': return 'SOAP ready';
    case 'entered': return 'Entered in AVImark';
    case 'completed': return 'Completed';
    default: return status;
  }
}
function statusTone(status: Visit['status']): string {
  switch (status) {
    case 'draft': return 'bg-slate-100 text-slate-700 ring-slate-200';
    case 'transcribed': return 'bg-amber-50 text-amber-800 ring-amber-200';
    case 'soap_ready': return 'bg-[#EAF9F7] text-[#0F6F68] ring-[#BFE7E2]';
    case 'entered': return 'bg-emerald-50 text-emerald-800 ring-emerald-200';
    case 'completed': return 'bg-emerald-100 text-emerald-900 ring-emerald-300';
    default: return 'bg-slate-100 text-slate-700 ring-slate-200';
  }
}
