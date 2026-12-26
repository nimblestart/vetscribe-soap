import React from 'react';
import {
  Wand2,
  Plus,
  Trash2,
  ArrowRight,
  Loader2,
  Stethoscope,
  ClipboardList,
  Activity,
  Brain,
  ListChecks,
} from 'lucide-react';
import type { Visit, SoapNote } from '../lib/types';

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
  onFillDemoSoap: () => void;
  onGoHandoff: () => void;
  busy: string | null;
}) {
  const { draft, onSubjective, onObjective, onAssessment, addAssessment, removeAssessment, onPlan, addPlan, removePlan, onSoap, onGenerate, onFillDemoSoap, onGoHandoff, busy } = props;
  const s = draft.soap;

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div>
          <h3 className="text-base font-semibold text-slate-900">SOAP note (editable)</h3>
          <p className="text-sm text-slate-600">Review and correct the generated note before handing it off for AVImark entry. Everything here is saved automatically.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={onGenerate}
            disabled={!!busy || (!draft.audioFile && !draft.transcript.trim())}
            className="inline-flex items-center gap-2 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-sm font-medium text-teal-800 hover:bg-teal-100 disabled:opacity-50"
          >
            {busy?.includes('Generating') ? <Loader2 size={15} className="animate-spin" /> : <Wand2 size={15} />}
            Regenerate from source
          </button>
          <button
            onClick={onFillDemoSoap}
            disabled={!!busy}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            title="Fill a sample SOAP note locally (no API needed)"
          >
            <Wand2 size={15} /> Fill demo SOAP
          </button>
          <button
            onClick={onGoHandoff}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3 py-2 text-sm font-medium text-white hover:bg-teal-800"
          >
            Go to AVImark handoff <ArrowRight size={15} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {/* Subjective */}
        <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-5">
          <SectionHeader icon={<ClipboardList size={16} />} title="S — Subjective" subtitle="History, complaint, context" color="teal" />
          <div className="mt-4 space-y-3">
            <Field label="Chief complaint">
              <input className={inputCls} value={s.subjective.chiefComplaint} onChange={e => onSubjective({ chiefComplaint: e.target.value })} placeholder="Primary reason for visit" />
            </Field>
            <Field label="History / HPI">
              <textarea className={areaCls} value={s.subjective.history} onChange={e => onSubjective({ history: e.target.value })} placeholder="Duration, progression, appetite/thirst, V/D/C/S, urination/defecation, prior episodes…" />
            </Field>
            <Field label="Current medications / preventives">
              <textarea className={`${inputCls} min-h-[72px]`} value={s.subjective.medications} onChange={e => onSubjective({ medications: e.target.value })} placeholder="Meds, supplements, heartworm/flea/tick preventives (dose/frequency if known)" />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Allergies">
                <input className={inputCls} value={s.subjective.allergies} onChange={e => onSubjective({ allergies: e.target.value })} placeholder="Drug/food/environmental or NKDA" />
              </Field>
              <Field label="Diet">
                <input className={inputCls} value={s.subjective.diet} onChange={e => onSubjective({ diet: e.target.value })} placeholder="Food, amount, treats" />
              </Field>
            </div>
            <Field label="Environment / lifestyle">
              <input className={inputCls} value={s.subjective.environment} onChange={e => onSubjective({ environment: e.target.value })} placeholder="Indoor/outdoor, other pets, boarding/travel, toxin exposure risk" />
            </Field>
          </div>
        </section>

        {/* Objective */}
        <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-5">
          <SectionHeader icon={<Activity size={16} />} title="O — Objective" subtitle="Vitals and physical exam" color="sky" />
          <div className="mt-4 space-y-3">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Field label="Attitude / mentation">
                <input className={inputCls} value={s.objective.attitude} onChange={e => onObjective({ attitude: e.target.value })} placeholder="BAR, QAR..." />
              </Field>
              <Field label="Temp">
                <input className={inputCls} value={s.objective.temperature} onChange={e => onObjective({ temperature: e.target.value })} placeholder="e.g. 101.2 F" />
              </Field>
              <Field label="Heart rate">
                <input className={inputCls} value={s.objective.heartRate} onChange={e => onObjective({ heartRate: e.target.value })} placeholder="e.g. 120 bpm" />
              </Field>
              <Field label="Resp. rate">
                <input className={inputCls} value={s.objective.respiratoryRate} onChange={e => onObjective({ respiratoryRate: e.target.value })} placeholder="e.g. 24 brpm" />
              </Field>
              <Field label="Weight">
                <input className={inputCls} value={s.objective.weight} onChange={e => onObjective({ weight: e.target.value })} placeholder="e.g. 12.4 kg" />
              </Field>
              <Field label="BCS">
                <input className={inputCls} value={s.objective.bcs} onChange={e => onObjective({ bcs: e.target.value })} placeholder="e.g. 5/9" />
              </Field>
              <Field label="MM / CRT">
                <input className={inputCls} value={s.objective.mmCrt} onChange={e => onObjective({ mmCrt: e.target.value })} placeholder="Pink, moist, <2s" />
              </Field>
              <Field label="Hydration">
                <input className={inputCls} value={s.objective.hydration} onChange={e => onObjective({ hydration: e.target.value })} placeholder="euhydrated / 5%..." />
              </Field>
              <Field label="Pain score">
                <input className={inputCls} value={s.objective.painScore} onChange={e => onObjective({ painScore: e.target.value })} placeholder="e.g. 0/4" />
              </Field>
            </div>
            <Field label="Physical exam (by system)">
              <textarea
                className={`${inputCls} min-h-[180px] leading-relaxed font-[ui-monospace,SFMono-Regular,Menlo,monospace] text-[13px]`}
                value={s.objective.physicalExam}
                onChange={e => onObjective({ physicalExam: e.target.value })}
                placeholder={"General: BAR, ambulatory\nEENT: no ocular/nasal discharge\nOral: mild tartar\nCV: no murmur, pulses strong/synchronous\nResp: eupneic, lungs clear\nAbd: soft, non-painful\nMSK: no lameness\nSkin: NSF\nLN: WNL\nNeuro: appropriate"}
              />
            </Field>
            <Field label="Diagnostics / in-house results">
              <textarea className={`${inputCls} min-h-[72px]`} value={s.objective.diagnostics} onChange={e => onObjective({ diagnostics: e.target.value })} placeholder="4Dx, fecal, CBC/chem, UA, cytology, imaging findings…" />
            </Field>
          </div>
        </section>

        {/* Assessment */}
        <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-5">
          <SectionHeader icon={<Brain size={16} />} title="A — Assessment" subtitle="Problems, diagnoses, differentials" color="violet" />
          <div className="mt-4 space-y-4">
            {s.assessment.map((a, i) => (
              <div key={i} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700">Problem {i + 1}</span>
                  {s.assessment.length > 1 && (
                    <button onClick={() => removeAssessment(i)} className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-red-600 hover:bg-red-50">
                      <Trash2 size={12} /> Remove
                    </button>
                  )}
                </div>
                <div className="space-y-2">
                  <input className={inputCls} value={a.problem} onChange={e => onAssessment(i, { problem: e.target.value })} placeholder="Problem / diagnosis" />
                  <input className={inputCls} value={a.differentials} onChange={e => onAssessment(i, { differentials: e.target.value })} placeholder="Differentials (if applicable)" />
                  <textarea className={`${inputCls} min-h-[60px]`} value={a.rationale} onChange={e => onAssessment(i, { rationale: e.target.value })} placeholder="Brief rationale / supporting findings" />
                </div>
              </div>
            ))}
            <button onClick={addAssessment} className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-600 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800">
              <Plus size={15} /> Add problem
            </button>
          </div>
        </section>

        {/* Plan */}
        <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-5">
          <SectionHeader icon={<ListChecks size={16} />} title="P — Plan" subtitle="Diagnostics, treatment, Rx, follow-up" color="emerald" />
          <div className="mt-4 space-y-4">
            {s.plan.map((p, i) => (
              <div key={i} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700">Plan {s.plan.length > 1 ? i + 1 : ''}{p.problem ? ` — ${p.problem}` : ''}</span>
                  {s.plan.length > 1 && (
                    <button onClick={() => removePlan(i)} className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-red-600 hover:bg-red-50">
                      <Trash2 size={12} /> Remove
                    </button>
                  )}
                </div>
                <div className="space-y-2">
                  <input className={inputCls} value={p.problem} onChange={e => onPlan(i, { problem: e.target.value })} placeholder="Related problem (optional)" />
                  <Field label="Diagnostics">
                    <textarea className={`${inputCls} min-h-[56px]`} value={p.diagnostics} onChange={e => onPlan(i, { diagnostics: e.target.value })} placeholder="Tests ordered/performed, samples submitted" />
                  </Field>
                  <Field label="Treatments / procedures">
                    <textarea className={`${inputCls} min-h-[56px]`} value={p.treatments} onChange={e => onPlan(i, { treatments: e.target.value })} placeholder="Treatments given, vaccines (site/lot if known), procedures" />
                  </Field>
                  <Field label="Medications / Rx (AVImark-ready)">
                    <textarea className={`${inputCls} min-h-[90px] font-[ui-monospace,SFMono-Regular,Menlo,monospace] text-[13px]`} value={p.medications} onChange={e => onPlan(i, { medications: e.target.value })} placeholder={"One per line:\nCarprofen 100 mg - 1 tab PO q12h x 7 days (with food)\nGabapentin 100 mg - 1 cap PO q8-12h x 7 days"} />
                  </Field>
                  <Field label="Client education">
                    <textarea className={`${inputCls} min-h-[56px]`} value={p.clientEducation} onChange={e => onPlan(i, { clientEducation: e.target.value })} placeholder="Home care instructions, diet, activity restriction, monitoring" />
                  </Field>
                  <Field label="Follow-up">
                    <input className={inputCls} value={p.followUp} onChange={e => onPlan(i, { followUp: e.target.value })} placeholder="Recheck timing / when to call / ER warnings" />
                  </Field>
                </div>
              </div>
            ))}
            <button onClick={addPlan} className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-600 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800">
              <Plus size={15} /> Add plan item
            </button>
          </div>
        </section>
      </div>

      {/* Communication / summary */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-5">
        <SectionHeader icon={<Stethoscope size={16} />} title="Client communication & follow-up summary" subtitle="Useful for AVImark callback notes and discharge" color="slate" />
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          <Field label="Client communication / consent / declined items">
            <textarea className={areaCls} value={s.clientCommunication} onChange={e => onSoap({ clientCommunication: e.target.value })} placeholder="Discussed findings, options, estimate, consent/declines, owner questions…" />
          </Field>
          <Field label="Follow-up summary (one-liner for reminder/callback)">
            <textarea className={areaCls} value={s.followUpSummary} onChange={e => onSoap({ followUpSummary: e.target.value })} placeholder="e.g. Recheck in 10-14 days for ear recheck; call sooner if not improving." />
          </Field>
        </div>
      </section>
    </div>
  );
}

function SectionHeader({ icon, title, subtitle, color }: { icon: React.ReactNode; title: string; subtitle: string; color: 'teal' | 'sky' | 'violet' | 'emerald' | 'slate' }) {
  const colors: Record<string, string> = {
    teal: 'bg-teal-50 text-teal-700 ring-teal-200',
    sky: 'bg-sky-50 text-sky-700 ring-sky-200',
    violet: 'bg-violet-50 text-violet-700 ring-violet-200',
    emerald: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    slate: 'bg-slate-100 text-slate-700 ring-slate-200',
  };
  return (
    <div className="flex items-start gap-3">
      <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ring-1 ${colors[color]}`}>{icon}</div>
      <div>
        <h3 className="text-base font-semibold text-slate-900">{title}</h3>
        <p className="text-xs text-slate-500">{subtitle}</p>
      </div>
    </div>
  );
}

// Re-export Field/inputCls for App
export { inputCls };
