import React from 'react';
import { Copy, Check, RefreshCw, Loader2, Wand2, ChevronDown, ChevronUp } from 'lucide-react';
import type { Visit, SoapNote, SoapSectionKey } from '../lib/types';
import { formatSoapSection, formatFullForAvimark } from '../lib/format';

const inputCls = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none ring-teal-600/20 placeholder:text-slate-400 focus:border-teal-400 focus:ring-4';
const labelCls = 'mb-1 block text-xs font-medium text-slate-600';
const areaCls = `${inputCls} min-h-[84px] leading-relaxed`;

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className={labelCls}>{label}</span>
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
  const [open, setOpen] = React.useState<Record<SectionKey, boolean>>({ subjective: true, objective: false, assessment: false, plan: false });

  const copy = async (key: string, text: string, label: string) => {
    await onCopy(text, label);
    setCopied(key);
    window.setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
  };

  const allTransferred = draft.transfer.subjective && draft.transfer.objective && draft.transfer.assessment && draft.transfer.plan;
  const canGenerate = !!(draft.audioFile || draft.transcript.trim() || (draft.notes || '').trim());

  const hasContent = (section: SectionKey): boolean => {
    const so = s as any;
    if (section === 'subjective') return Object.values(so.subjective || {}).some((v: any) => String(v||'').trim());
    if (section === 'objective') return Object.values(so.objective || {}).some((v: any) => String(v||'').trim());
    if (section === 'assessment') return (so.assessment||[]).some((a:any)=>[a.problem,a.differentials,a.rationale].some((v:any)=>String(v||'').trim()));
    return (so.plan||[]).some((p:any)=>[p.problem,p.diagnostics,p.treatments,p.medications,p.clientEducation,p.followUp].some((v:any)=>String(v||'').trim())) || String(so.clientCommunication||'').trim() || String(so.followUpSummary||'').trim();
  };

  const SectionShell = ({ section, title, subtitle, children }: { section: SectionKey; title: string; subtitle: string; children: React.ReactNode }) => {
    const transferred = draft.transfer[section];
    const isBusy = busy === `regen-${section}`;
    const populated = hasContent(section);
    return (
      <section className="rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
          <button type="button" onClick={() => setOpen((o) => ({ ...o, [section]: !o[section] }))} className="flex min-w-0 items-start gap-3 text-left">
            <div className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm font-bold ${section==='subjective'?'bg-teal-50 text-teal-700':section==='objective'?'bg-sky-50 text-sky-700':section==='assessment'?'bg-violet-50 text-violet-700':'bg-amber-50 text-amber-800'}`}>
              {section === 'subjective' ? 'S' : section === 'objective' ? 'O' : section === 'assessment' ? 'A' : 'P'}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-base font-semibold text-slate-900">{title}</h3>
                <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${populated ? 'bg-teal-50 text-teal-700 ring-teal-200' : 'bg-slate-50 text-slate-500 ring-slate-200'}`}>
                  {populated ? 'Content' : 'Empty'}
                </span>
                <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${transferred ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-slate-50 text-slate-600 ring-slate-200'}`}>
                  {transferred ? 'Transferred' : 'Not transferred'}
                </span>
              </div>
              <p className="text-xs text-slate-500">{subtitle}</p>
            </div>
          </button>
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => setOpen((o) => ({ ...o, [section]: !o[section] }))} className="rounded-md p-2 text-slate-400 hover:bg-slate-50 hover:text-slate-700">
              {open[section] ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
          </div>
        </div>
        {open[section] && (
          <div className="p-4 sm:p-5">
            {children}
            <div className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
              <label className="inline-flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600" checked={transferred} onChange={(e) => onToggleTransfer(section, e.target.checked)} />
                <span>Marked as transferred to AVImark</span>
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => void onRegenerateSection(section)} disabled={!!busy || !canGenerate} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                  {isBusy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Regenerate section
                </button>
                <button type="button" onClick={() => void copy(section, formatSoapSection(section === 'subjective' ? 'S' : section === 'objective' ? 'O' : section === 'assessment' ? 'A' : 'P', draft), title)} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800">
                  {copied === section ? <Check size={14} /> : <Copy size={14} />} {copied === section ? 'Copied' : `Copy ${section === 'subjective' ? 'S' : section === 'objective' ? 'O' : section === 'assessment' ? 'A' : 'P'}`}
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
      <div className="no-print flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div>
          <h3 className="text-base font-semibold text-slate-900">SOAP note review</h3>
          <p className="text-sm text-slate-600">Review and edit each section, then copy into the matching AVImark field. Copying does <span className="font-medium">not</span> mark a section transferred.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => void onGenerate()} disabled={!!busy || !canGenerate} className="inline-flex items-center gap-2 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-sm font-medium text-teal-800 hover:bg-teal-100 disabled:opacity-50">
            {busy === 'generate' ? <Loader2 size={15} className="animate-spin" /> : <Wand2 size={15} />} Regenerate all
          </button>
          <button onClick={() => void copy('all', formatFullForAvimark(draft), 'Complete SOAP')} className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3 py-2 text-sm font-semibold text-white hover:bg-teal-800">
            {copied === 'all' ? <Check size={15} /> : <Copy size={15} />} {copied === 'all' ? 'Copied complete SOAP' : 'Copy Complete SOAP'}
          </button>
        </div>
      </div>

      <SectionShell section="subjective" title="Subjective" subtitle="History, complaint, context">
        <div className="space-y-3">
          <Field label="Chief complaint"><input className={inputCls} value={s.subjective.chiefComplaint} onChange={e => onSubjective({ chiefComplaint: e.target.value })} placeholder="Primary reason for visit" /></Field>
          <Field label="History / HPI"><textarea className={areaCls} value={s.subjective.history} onChange={e => onSubjective({ history: e.target.value })} placeholder="Duration, progression, appetite/thirst, V/D/C/S, urination/defecation, prior episodes..." /></Field>
          <Field label="Current medications / preventives"><textarea className={`${inputCls} min-h-[72px]`} value={s.subjective.medications} onChange={e => onSubjective({ medications: e.target.value })} placeholder="Meds, supplements, preventives (dose/frequency if known)" /></Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Allergies"><input className={inputCls} value={s.subjective.allergies} onChange={e => onSubjective({ allergies: e.target.value })} placeholder="Drug/food/environmental or NKDA" /></Field>
            <Field label="Diet"><input className={inputCls} value={s.subjective.diet} onChange={e => onSubjective({ diet: e.target.value })} placeholder="Food, amount, treats" /></Field>
          </div>
          <Field label="Environment / lifestyle"><input className={inputCls} value={s.subjective.environment} onChange={e => onSubjective({ environment: e.target.value })} placeholder="Indoor/outdoor, other pets, exposure risk" /></Field>
        </div>
      </SectionShell>

      <SectionShell section="objective" title="Objective" subtitle="Vitals and physical exam">
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Field label="Attitude / mentation"><input className={inputCls} value={s.objective.attitude} onChange={e => onObjective({ attitude: e.target.value })} placeholder="BAR, QAR..." /></Field>
            <Field label="Temp"><input className={inputCls} value={s.objective.temperature} onChange={e => onObjective({ temperature: e.target.value })} placeholder="e.g. 101.2 F" /></Field>
            <Field label="Heart rate"><input className={inputCls} value={s.objective.heartRate} onChange={e => onObjective({ heartRate: e.target.value })} placeholder="e.g. 120 bpm" /></Field>
            <Field label="Resp. rate"><input className={inputCls} value={s.objective.respiratoryRate} onChange={e => onObjective({ respiratoryRate: e.target.value })} placeholder="e.g. 24 brpm" /></Field>
            <Field label="Weight"><input className={inputCls} value={s.objective.weight} onChange={e => onObjective({ weight: e.target.value })} placeholder="e.g. 12.4 kg" /></Field>
            <Field label="BCS"><input className={inputCls} value={s.objective.bcs} onChange={e => onObjective({ bcs: e.target.value })} placeholder="e.g. 5/9" /></Field>
            <Field label="MM / CRT"><input className={inputCls} value={s.objective.mmCrt} onChange={e => onObjective({ mmCrt: e.target.value })} placeholder="Pink, moist, <2s" /></Field>
            <Field label="Hydration"><input className={inputCls} value={s.objective.hydration} onChange={e => onObjective({ hydration: e.target.value })} placeholder="euhydrated / 5%..." /></Field>
            <Field label="Pain score"><input className={inputCls} value={s.objective.painScore} onChange={e => onObjective({ painScore: e.target.value })} placeholder="e.g. 0/4" /></Field>
          </div>
          <Field label="Physical exam (by system)"><textarea className={`${inputCls} min-h-[180px] leading-relaxed font-[ui-monospace,SFMono-Regular,Menlo,monospace] text-[13px]`} value={s.objective.physicalExam} onChange={e => onObjective({ physicalExam: e.target.value })} placeholder={"General: BAR, ambulatory\nEENT: ...\nCV: ...\nResp: ...\nAbd: ...\nMSK/Neuro: ...\nSkin/LN: ..."} /></Field>
          <Field label="Diagnostics / in-house results"><textarea className={`${inputCls} min-h-[72px]`} value={s.objective.diagnostics} onChange={e => onObjective({ diagnostics: e.target.value })} placeholder="4Dx, fecal, CBC/chem, UA, cytology, imaging findings..." /></Field>
        </div>
      </SectionShell>

      <SectionShell section="assessment" title="Assessment" subtitle="Problems, diagnoses, differentials">
        <div className="space-y-4">
          {s.assessment.map((a, i) => (
            <div key={i} className="rounded-xl border border-slate-200 bg-slate-50/50 p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-600">Problem {i + 1}</span>
                {s.assessment.length > 1 && <button type="button" onClick={() => removeAssessment(i)} className="text-xs text-red-600 hover:underline">Remove</button>}
              </div>
              <div className="space-y-3">
                <Field label="Problem / diagnosis"><input className={inputCls} value={a.problem} onChange={e => onAssessment(i, { problem: e.target.value })} placeholder="e.g. Acute vomiting" /></Field>
                <Field label="Differentials"><input className={inputCls} value={a.differentials} onChange={e => onAssessment(i, { differentials: e.target.value })} placeholder="e.g. dietary indiscretion, pancreatitis..." /></Field>
                <Field label="Rationale / evidence"><textarea className={`${inputCls} min-h-[64px]`} value={a.rationale} onChange={e => onAssessment(i, { rationale: e.target.value })} placeholder="Why this assessment fits; note uncertainty if present." /></Field>
              </div>
            </div>
          ))}
          <button type="button" onClick={addAssessment} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">+ Add problem</button>
        </div>
      </SectionShell>

      <SectionShell section="plan" title="Plan" subtitle="Diagnostics, treatment, medications, follow-up">
        <div className="space-y-4">
          {s.plan.map((p, i) => (
            <div key={i} className="rounded-xl border border-slate-200 bg-slate-50/50 p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-600">Plan {i + 1}</span>
                {s.plan.length > 1 && <button type="button" onClick={() => removePlan(i)} className="text-xs text-red-600 hover:underline">Remove</button>}
              </div>
              <div className="space-y-3">
                <Field label="Problem (links to assessment)"><input className={inputCls} value={p.problem} onChange={e => onPlan(i, { problem: e.target.value })} placeholder="Problem this plan addresses" /></Field>
                <Field label="Diagnostics"><textarea className={`${inputCls} min-h-[60px]`} value={p.diagnostics} onChange={e => onPlan(i, { diagnostics: e.target.value })} placeholder="Tests recommended/performed" /></Field>
                <Field label="Treatments / procedures"><textarea className={`${inputCls} min-h-[60px]`} value={p.treatments} onChange={e => onPlan(i, { treatments: e.target.value })} placeholder="Treatments given, procedures" /></Field>
                <Field label="Medications / Rx (one per line)"><textarea className={`${inputCls} min-h-[72px] font-[ui-monospace,SFMono-Regular,Menlo,monospace] text-[13px]`} value={p.medications} onChange={e => onPlan(i, { medications: e.target.value })} placeholder="Drug name dose route frequency duration #qty" /></Field>
                <Field label="Client education"><textarea className={`${inputCls} min-h-[60px]`} value={p.clientEducation} onChange={e => onPlan(i, { clientEducation: e.target.value })} placeholder="Home care instructions discussed" /></Field>
                <Field label="Follow-up"><input className={inputCls} value={p.followUp} onChange={e => onPlan(i, { followUp: e.target.value })} placeholder="Recheck timing / ER precautions" /></Field>
              </div>
            </div>
          ))}
          <button type="button" onClick={addPlan} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">+ Add plan item</button>
          <div className="grid grid-cols-1 gap-3 pt-2">
            <Field label="Client communication"><textarea className={`${inputCls} min-h-[60px]`} value={s.clientCommunication} onChange={e => onSoap({ clientCommunication: e.target.value })} placeholder="What was discussed/agreed with owner; consent/declines." /></Field>
            <Field label="Follow-up summary (for AVImark reminder)"><input className={inputCls} value={s.followUpSummary} onChange={e => onSoap({ followUpSummary: e.target.value })} placeholder="Concise follow-up line" /></Field>
          </div>
        </div>
      </SectionShell>

      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h4 className="text-sm font-semibold text-slate-900">Visit completion</h4>
            <p className="text-xs text-slate-500">{allTransferred ? 'All sections marked transferred. You can mark this visit completed.' : 'Mark each section as transferred after you paste it into AVImark. All four must be confirmed before completing.'}</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500">{['S','O','A','P'].filter((_,i)=> [draft.transfer.subjective,draft.transfer.objective,draft.transfer.assessment,draft.transfer.plan][i]).length}/4 transferred</span>
            <button type="button" onClick={() => void onMarkCompleted()} disabled={!!busy || !allTransferred} className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50">
              {draft.status === 'completed' ? 'Completed' : 'Mark visit completed'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
