import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Mic,
  Square,
  Pause,
  Play,
  Trash2,
  Plus,
  FileText,
  ClipboardCopy,
  CheckCircle2,
  ChevronLeft,
  Loader2,
  AlertCircle,
  Stethoscope,
  AudioLines,
  Wand2,
  X,
  Check,
  Circle,
} from 'lucide-react';
import * as api from './lib/api';
import type { Visit, VisitMeta, ConfigResponse } from './lib/types';
import { formatDateTime, statusLabel, statusTone, formatDuration, copyToClipboard, formatFullForAvimark } from './lib/format';
import { HandoffTab } from './components/HandoffTab';

type Tab = 'visit' | 'handoff';

export default function App() {
  const [config, setConfig] = useState<ConfigResponse | null>(null);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('visit');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [mobileListOpen, setMobileListOpen] = useState(true);

  const [draft, setDraft] = useState<Visit | null>(null);
  const saveTimer = useRef<number | null>(null);
  const lastSavedRef = useRef<string>('');

  const refreshVisits = useCallback(async (keepSelection = true) => {
    const list = await api.listVisits();
    setVisits(list);
    if (!keepSelection) return;
    if (selectedId && !list.some((v) => v.id === selectedId)) {
      setSelectedId(list[0]?.id ?? null);
    }
  }, [selectedId]);

  useEffect(() => {
    (async () => {
      try {
        setLoading(true);
        const [cfg, list] = await Promise.all([api.getConfig(), api.listVisits()]);
        setConfig(cfg);
        setVisits(list);
        if (list.length > 0) {
          setSelectedId(list[0].id);
          setDraft(structuredClone(list[0]));
          lastSavedRef.current = serializeVisit(list[0]);
          setMobileListOpen(false);
        } else {
          setMobileListOpen(true);
        }
      } catch (e: any) {
        setError(e.message || 'Failed to load app.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setDraft(null);
      return;
    }
    const v = visits.find((x) => x.id === selectedId);
    if (v) {
      setDraft(structuredClone(v));
      lastSavedRef.current = serializeVisit(v);
    }
  }, [selectedId]); // eslint-disable-line react-hooks/exhaustive-deps

  const applyServerVisit = useCallback((v: Visit) => {
    setVisits((prev) => {
      const idx = prev.findIndex((x) => x.id === v.id);
      const next = idx === -1 ? [v, ...prev] : prev.map((x) => (x.id === v.id ? v : x));
      return next.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
    });
    setDraft(structuredClone(v));
    lastSavedRef.current = serializeVisit(v);
  }, []);

  const showNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice((n) => (n === msg ? null : n)), 2600);
  };

  const persistDraft = useCallback(async (d: Visit, silent = true) => {
    const serialized = serializeVisit(d);
    if (serialized === lastSavedRef.current) return;
    try {
      const saved = await api.updateVisit(d.id, {
        meta: d.meta,
        transcript: d.transcript,
        soap: d.soap,
        handoffText: d.handoffText,
        avimarkNotes: d.avimarkNotes,
        enteredBy: d.enteredBy,
        status: d.status,
        audioDurationSec: d.audioDurationSec,
      });
      lastSavedRef.current = serializeVisit(saved);
      setVisits((prev) => prev.map((v) => (v.id === saved.id ? { ...v, ...saved } : v)));
      if (!silent) showNotice('Saved');
    } catch (e: any) {
      if (!silent) setError(e.message || 'Save failed.');
    }
  }, []);

  const scheduleSave = useCallback((next: Visit) => {
    setDraft(next);
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      void persistDraft(next, true);
    }, 900);
  }, [persistDraft]);

  const flushSave = useCallback(async () => {
    if (saveTimer.current) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    if (draft) await persistDraft(draft, false);
  }, [draft, persistDraft]);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'hidden') void flushSave();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [flushSave]);

  const handleCreate = async () => {
    try {
      setBusy('Creating visit…');
      setError(null);
      const v = await api.createVisit();
      setVisits((prev) => [v, ...prev]);
      setSelectedId(v.id);
      setDraft(structuredClone(v));
      lastSavedRef.current = serializeVisit(v);
      setTab('visit');
      setMobileListOpen(false);
    } catch (e: any) {
      setError(e.message || 'Could not create visit.');
    } finally {
      setBusy(null);
    }
  };

  const handleLoadDemo = async () => {
    try {
      setBusy('Loading demo visit...');
      setError(null);
      const v = await api.createDemoVisit();
      setVisits((prev) => [v, ...prev.filter((x) => x.id !== v.id)]);
      setSelectedId(v.id);
      setDraft(structuredClone(v));
      lastSavedRef.current = serializeVisit(v);
      setTab('visit');
      setMobileListOpen(false);
      showNotice('Demo visit loaded. Click "Generate SOAP note" to test.');
    } catch (e: any) {
      setError(e.message || 'Could not load demo visit.');
    } finally {
      setBusy(null);
    }
  };

  const updateMeta = (patch: Partial<VisitMeta>) => {
    if (!draft) return;
    scheduleSave({ ...draft, meta: { ...draft.meta, ...patch } });
  };

  const handleGenerate = async () => {
    if (!draft) return;
    setError(null);
    setBusy('Generating SOAP note with Gemini…');
    try {
      if (saveTimer.current) {
        window.clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
      const saved = await api.updateVisit(draft.id, {
        meta: draft.meta,
        transcript: draft.transcript,
        soap: draft.soap,
        handoffText: draft.handoffText,
      });
      applyServerVisit(saved);
      const generated = await api.generateSoap(draft.id, {
        transcript: draft.transcript,
        meta: draft.meta,
        model: config?.defaultModel,
      });
      const seeded: Visit = { ...generated, handoffText: formatFullForAvimark(generated) };
      applyServerVisit(seeded);
      await api.updateVisit(seeded.id, { handoffText: seeded.handoffText, status: seeded.status, soap: seeded.soap, transcript: seeded.transcript });
      lastSavedRef.current = serializeVisit(seeded);
      setTab('handoff');
      showNotice('SOAP note ready. Review and copy into AVImark.');
    } catch (e: any) {
      setError(e.message || 'Generation failed.');
      try {
        const v = await api.getVisit(draft.id);
        applyServerVisit(v);
      } catch {
        /* ignore */
      }
    } finally {
      setBusy(null);
    }
  };

  const handleFillDemoSoap = () => {
    if (!draft) return;
    const demo = buildDemoSoap(draft);
    const seeded: Visit = { ...demo, handoffText: formatFullForAvimark(demo) };
    scheduleSave(seeded);
    setTab('handoff');
    showNotice('Sample SOAP filled in. Review, then copy into AVImark.');
  };

  const handleDelete = async (id: string) => {
    const v = visits.find((x) => x.id === id);
    const name = v?.meta.patientName || 'this visit';
    if (!window.confirm(`Delete ${name}? This removes the visit and its recording.`)) return;
    try {
      setBusy('Deleting…');
      await api.deleteVisit(id);
      const nextList = visits.filter((x) => x.id !== id);
      setVisits(nextList);
      if (selectedId === id) {
        const next = nextList[0] || null;
        setSelectedId(next?.id ?? null);
        setDraft(next ? structuredClone(next) : null);
        lastSavedRef.current = next ? serializeVisit(next) : '';
        if (!next) setMobileListOpen(true);
      }
      showNotice('Visit deleted');
    } catch (e: any) {
      setError(e.message || 'Delete failed.');
    } finally {
      setBusy(null);
    }
  };

  const handleMarkEntered = async () => {
    if (!draft) return;
    try {
      setBusy('Updating status…');
      if (saveTimer.current) {
        window.clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
      await api.updateVisit(draft.id, { meta: draft.meta, transcript: draft.transcript, soap: draft.soap, handoffText: draft.handoffText, enteredBy: draft.enteredBy });
      const updated = await api.setVisitStatus(draft.id, draft.status === 'entered' ? 'soap_ready' : 'entered', draft.enteredBy);
      applyServerVisit(updated);
      showNotice(updated.status === 'entered' ? 'Marked as entered in AVImark' : 'Moved back to ready');
    } catch (e: any) {
      setError(e.message || 'Status update failed.');
    } finally {
      setBusy(null);
    }
  };

  const handleUploadAudio = async (blob: Blob, durationSec: number | null) => {
    if (!draft) return;
    setError(null);
    setBusy('Uploading recording…');
    try {
      if (saveTimer.current) {
        window.clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
      await persistDraft(draft, true);
      const updated = await api.uploadAudio(draft.id, blob, durationSec);
      applyServerVisit(updated);
      showNotice('Recording attached.');
    } catch (e: any) {
      setError(e.message || 'Audio upload failed.');
    } finally {
      setBusy(null);
    }
  };

  const handleCopy = async (text: string, label: string) => {
    const ok = await copyToClipboard(text);
    if (ok) showNotice(`${label} copied`);
    else setError('Could not copy to clipboard. Select and copy manually.');
  };

  const pendingCount = visits.filter((v) => v.status !== 'entered').length;

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-[1400px] items-center gap-3 px-4 py-3 sm:px-6">
          <button className="mr-1 inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 lg:hidden" onClick={() => setMobileListOpen((v) => !v)} aria-label="Toggle visit list">
            <FileText size={18} />
          </button>
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-700 text-white">
              <Stethoscope size={18} />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-base font-semibold tracking-tight text-slate-900">VetScribe</h1>
              <p className="truncate text-[11px] text-slate-500">Record → SOAP → AVImark</p>
            </div>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden text-xs text-slate-500 sm:inline">{pendingCount} pending</span>
            <button onClick={handleLoadDemo} className="hidden items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 sm:inline-flex">Demo</button>
            <button onClick={handleCreate} className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-teal-800">
              <Plus size={16} />
              <span>New visit</span>
            </button>
          </div>
        </div>
      </header>

      <div className="no-print mx-auto max-w-[1600px] px-4 sm:px-6">
        {error && (
          <div className="mt-4 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            <AlertCircle size={18} className="mt-0.5 shrink-0" />
            <div className="flex-1">{error}</div>
            <button onClick={() => setError(null)} className="rounded p-1 hover:bg-red-100"><X size={16} /></button>
          </div>
        )}
        {notice && !error && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 animate-slide-up">
            <Check size={16} className="shrink-0" />
            <span>{notice}</span>
          </div>
        )}
        {busy && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-900">
            <Loader2 size={16} className="animate-spin" />
            <span>{busy}</span>
          </div>
        )}
      </div>

      <div className="mx-auto grid max-w-[1600px] grid-cols-1 gap-4 px-4 py-4 sm:px-6 lg:grid-cols-[320px_minmax(0,1fr)] lg:gap-6 lg:py-6">
        <aside className={`no-print ${mobileListOpen ? 'block' : 'hidden'} lg:block`}>
          <div className="rounded-2xl border border-slate-200/80 bg-white shadow-sm">
            <div className="border-b border-slate-200 p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-800">Visits</h2>
                <span className="text-xs text-slate-500">{visits.length}</span>
              </div>
            </div>
            <div className="max-h-[calc(100vh-260px)] overflow-auto p-2">
              {loading ? (
                <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500"><Loader2 size={16} className="animate-spin" /> Loading…</div>
              ) : visits.length === 0 ? (
                <div className="px-3 py-10 text-center">
                  <p className="text-sm font-medium text-slate-700">No visits yet</p>
                  <p className="mt-1 text-xs text-slate-500">Create a visit or load the demo.</p>
                  <div className="mt-4 flex flex-col items-center gap-2">
                    <button onClick={handleCreate} className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3 py-2 text-sm font-medium text-white hover:bg-teal-800"><Plus size={15} /> New visit</button>
                    <button onClick={handleLoadDemo} className="inline-flex items-center gap-2 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-sm font-medium text-teal-800 hover:bg-teal-100"><Wand2 size={15} /> Load demo</button>
                  </div>
                </div>
              ) : (
                <ul className="space-y-1">
                  {visits.map((v) => (
                    <li key={v.id}>
                      <button onClick={() => { setSelectedId(v.id); setMobileListOpen(false); setTab('visit'); }} className={`w-full rounded-xl border px-3 py-3 text-left transition-colors ${v.id === selectedId ? 'border-teal-300 bg-teal-50/70 ring-1 ring-teal-200' : 'border-transparent hover:border-slate-200 hover:bg-slate-50'}`}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold text-slate-900">
                              {v.meta.patientName || 'Unnamed patient'}
                              {v.meta.ownerName ? <span className="font-normal text-slate-500"> · {v.meta.ownerName}</span> : null}
                            </div>
                            <div className="mt-0.5 truncate text-xs text-slate-500">{v.meta.reason || v.meta.presentingComplaint || 'No reason entered'}</div>
                          </div>
                          {v.audioFile && <AudioLines size={14} className="mt-0.5 shrink-0 text-teal-600" />}
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${statusTone(v.status)}`}>{statusLabel(v.status)}</span>
                          <span className="text-[11px] text-slate-400">{formatDateTime(v.updatedAt)}</span>
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </aside>

        <main className="min-w-0">
          {!draft ? (
            <div className="no-print flex min-h-[420px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/60 p-8 text-center">
              <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-teal-50 text-teal-700 ring-1 ring-teal-200">
                <Stethoscope size={30} />
              </div>
              <h2 className="text-xl font-semibold text-slate-900">Record a visit. Get a SOAP note.</h2>
              <p className="mt-2 max-w-lg text-sm leading-relaxed text-slate-600">Record or upload the visit, generate a SOAP note with Gemini, then copy it into AVImark.</p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <button onClick={handleCreate} className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-teal-800"><Plus size={16} /> New visit</button>
                <button onClick={handleLoadDemo} className="inline-flex items-center gap-2 rounded-lg border border-teal-200 bg-white px-4 py-2.5 text-sm font-semibold text-teal-800 hover:bg-teal-50"><Wand2 size={16} /> Load demo</button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="no-print rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <button onClick={() => setMobileListOpen(true)} className="mr-1 inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 lg:hidden"><ChevronLeft size={14} /> Visits</button>
                      <h2 className="truncate text-xl font-semibold text-slate-900">{draft.meta.patientName || 'New visit'}</h2>
                      <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${statusTone(draft.status)}`}>{statusLabel(draft.status)}</span>
                    </div>
                    <p className="mt-1 text-sm text-slate-500">{[draft.meta.ownerName, draft.meta.reason].filter(Boolean).join(' · ') || 'Add a few details, record the visit, then generate.'}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button onClick={() => { void flushSave(); }} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"><Check size={15} /> Save</button>
                    <button onClick={() => handleDelete(draft.id)} className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50"><Trash2 size={15} /> <span className="hidden sm:inline">Delete</span></button>
                  </div>
                </div>

                <div className="mt-4 flex gap-1 border-b border-slate-200">
                  {([
                    ['visit', 'Visit', <Mic size={15} key="i" />],
                    ['handoff', 'AVImark handoff', <ClipboardCopy size={15} key="i" />],
                  ] as const).map(([k, label, icon]) => (
                    <button key={k} onClick={() => { if (k !== 'visit') void flushSave(); setTab(k); }} className={`-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors ${tab === k ? 'border-teal-700 text-teal-800' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
                      {icon}{label}
                    </button>
                  ))}
                </div>
              </div>

              {tab === 'visit' && (
                <VisitTab
                  draft={draft}
                  config={config}
                  onMeta={updateMeta}
                  onTranscript={(t) => scheduleSave({ ...draft, transcript: t })}
                  onUploadAudio={handleUploadAudio}
                  onGenerate={handleGenerate}
                  onFillDemoSoap={handleFillDemoSoap}
                  busy={busy}
                />
              )}

              {tab === 'handoff' && (
                <HandoffTab
                  draft={draft}
                  onHandoffText={(text) => scheduleSave({ ...draft, handoffText: text })}
                  onCopy={handleCopy}
                  onMarkEntered={handleMarkEntered}
                  onEnteredBy={(name) => scheduleSave({ ...draft, enteredBy: name })}
                  busy={busy}
                />
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

function serializeVisit(v: Visit): string {
  return JSON.stringify({
    meta: v.meta,
    transcript: v.transcript,
    soap: v.soap,
    handoffText: v.handoffText,
    avimarkNotes: v.avimarkNotes,
    enteredBy: v.enteredBy,
    status: v.status,
  });
}

function buildDemoSoap(draft: Visit): Visit {
  const m = draft.meta;
  const demoSoap = {
    subjective: {
      chiefComplaint: m.reason || m.presentingComplaint || 'Vomiting',
      history: `Owner reports ${m.presentingComplaint || 'vomiting started yesterday, approximately 3 episodes (food/bile).'} Patient still drinking water. Appetite decreased today. No diarrhea reported. No known toxin exposure.`,
      medications: 'Heartgard monthly. No other medications reported.',
      allergies: 'No known allergies reported.',
      diet: 'Regular diet.',
      environment: 'Indoor/outdoor. No known toxin exposure.',
    },
    objective: {
      attitude: 'BAR (bright, alert, responsive)',
      temperature: '101.8 F',
      heartRate: '110 bpm',
      respiratoryRate: '24 brpm',
      weight: m.weight || '27.3 kg',
      bcs: '6/9',
      mmCrt: 'Pink, moist, CRT < 2 sec',
      hydration: 'Adequate',
      painScore: '',
      physicalExam: `General: BAR, ambulatory.\nEENT: Clear.\nOral: Mild tartar; MM pink/moist.\nCV: No murmur; regular rhythm.\nResp: Lungs clear.\nAbd: Mild cranial abdominal tension; no mass palpated.\nMSK/Neuro: Normal gait, appropriate.\nSkin/LN: No significant findings.`,
      diagnostics: 'None performed at this visit.',
    },
    assessment: [
      {
        problem: 'Acute vomiting',
        differentials: 'Dietary indiscretion, mild gastroenteritis; pancreatitis/foreign body less likely.',
        rationale: 'Acute onset, stable vitals/hydration, mild cranial abdominal tension.',
      },
    ],
    plan: [
      {
        problem: 'Acute vomiting',
        diagnostics: 'Monitor at home; consider labs/imaging if vomiting persists or worsens.',
        treatments: 'Cerenia injection administered in clinic (per record).',
        medications: 'Cerenia 24 mg tablets - give 1 tablet PO q24h x 4 days.',
        clientEducation: 'Bland diet 3 days then gradual transition. No treats. Monitor vomiting, appetite, stool, energy.',
        followUp: 'Recheck in 3-5 days if not improving. ER if persistent vomiting, lethargy, bloody diarrhea, or worsening pain.',
      },
    ],
    clientCommunication: 'Discussed likely GI upset, treatment, home care, and return precautions. Owner agreed to plan. (Demo note - verify before AVImark entry.)',
    followUpSummary: 'Recheck 3-5 days PRN; ER for worsening/persistent signs.',
  };
  return { ...draft, soap: demoSoap, status: 'soap_ready', modelUsed: 'demo-local-sample' };
}

const inputCls = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none ring-teal-600/20 placeholder:text-slate-400 focus:border-teal-400 focus:ring-4';
const labelCls = 'mb-1 block text-xs font-medium text-slate-600';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className={labelCls}>{label}</span>
      {children}
    </label>
  );
}

function VisitTab(props: {
  draft: Visit;
  config: ConfigResponse | null;
  onMeta: (patch: Partial<VisitMeta>) => void;
  onTranscript: (t: string) => void;
  onUploadAudio: (blob: Blob, durationSec: number | null) => Promise<void>;
  onGenerate: () => Promise<void>;
  onFillDemoSoap: () => void;
  busy: string | null;
}) {
  const { draft, onMeta, onTranscript, onUploadAudio, onGenerate, onFillDemoSoap, busy, config } = props;
  const m = draft.meta;

  return (
    <div className="space-y-4">
      <div className="no-print grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
        <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-5">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-slate-900">Visit details</h3>
            <p className="text-xs text-slate-500">Just the basics. Full patient demographics are already in AVImark.</p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Patient name *"><input className={inputCls} value={m.patientName} onChange={(e) => onMeta({ patientName: e.target.value })} placeholder="e.g. Bella" /></Field>
            <Field label="Owner (optional)"><input className={inputCls} value={m.ownerName} onChange={(e) => onMeta({ ownerName: e.target.value })} placeholder="e.g. Sarah Johnson" /></Field>
            <div className="sm:col-span-2">
              <Field label="Reason for visit (optional)">
                <input className={inputCls} value={m.reason} onChange={(e) => onMeta({ reason: e.target.value })} placeholder="e.g. Vomiting, ear infection, wellness exam" />
              </Field>
            </div>
          </div>

          <div className="mt-5 border-t border-slate-200 pt-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <label className="block text-sm font-medium text-slate-800">Notes for the scribe (optional)</label>
              <span className="text-[11px] text-slate-400">Type instead of/along with recording</span>
            </div>
            <textarea className={`${inputCls} min-h-[140px] leading-relaxed`} value={draft.transcript} onChange={(e) => onTranscript(e.target.value)} placeholder="Optional: type quick notes (symptoms, vitals, meds given, discharge plan). If you record audio, Gemini will transcribe it." />
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-5">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-slate-900">Record visit</h3>
            <p className="text-xs text-slate-500">Record on your phone/PC, or upload an audio file.</p>
          </div>
          <Recorder existingAudioUrl={draft.audioFile ? api.audioUrl(draft.id) : null} existingAudioName={draft.audioOriginalName} existingDuration={draft.audioDurationSec} onUpload={onUploadAudio} disabled={!!busy} />
        </section>
      </div>

      <div className="no-print rounded-2xl border border-teal-200 bg-gradient-to-r from-teal-50 to-cyan-50 p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-700 text-white"><Wand2 size={18} /></div>
              <div>
                <h3 className="text-base font-semibold text-slate-900">Generate SOAP note</h3>
                <p className="text-sm text-slate-600">
                  {draft.audioFile ? 'Gemini will transcribe the recording and draft a SOAP note.' : draft.transcript.trim() ? 'Gemini will turn your notes into a SOAP note.' : 'Add a recording or notes first, or use the sample.'}
                </p>
              </div>
            </div>
            {!config?.hasGeminiKey && (
              <p className="mt-2 text-xs text-amber-800">No Gemini API key set. Demo/sample mode will work; add <code className="rounded bg-amber-100 px-1">GEMINI_API_KEY</code> to <code className="rounded bg-amber-100 px-1">.env</code> and restart for real AI.</p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={onFillDemoSoap} disabled={!!busy} className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              Use sample note
            </button>
            <button onClick={onGenerate} disabled={!!busy || (!draft.audioFile && !draft.transcript.trim())} className="inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50">
              {busy?.includes('Generating') ? <Loader2 size={16} className="animate-spin" /> : <Wand2 size={16} />}
              {busy?.includes('Generating') ? 'Generating…' : 'Generate SOAP note'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
function Recorder(props: {
  existingAudioUrl: string | null;
  existingAudioName: string | null;
  existingDuration: number | null;
  onUpload: (blob: Blob, durationSec: number | null) => Promise<void>;
  disabled: boolean;
}) {
  const { existingAudioUrl, existingAudioName, existingDuration, onUpload, disabled } = props;
  const [state, setState] = useState<'idle' | 'recording' | 'paused' | 'recorded'>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [permError, setPermError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef<number>(0);
  const accumulatedRef = useRef<number>(0);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      cleanupStream();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (audioCtxRef.current) void audioCtxRef.current.close().catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cleanupStream = () => {
    if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    if (timerRef.current) { window.clearInterval(timerRef.current); timerRef.current = null; }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    mediaRecorderRef.current = null;
    analyserRef.current = null;
    if (audioCtxRef.current) { void audioCtxRef.current.close().catch(() => {}); audioCtxRef.current = null; }
    setLevel(0);
  };

  const startLevelMeter = (stream: MediaStream) => {
    try {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new Ctx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      audioCtxRef.current = ctx;
      analyserRef.current = analyser;
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (!analyserRef.current) return;
        analyserRef.current.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) { const v = (data[i] - 128) / 128; sum += v * v; }
        const rms = Math.sqrt(sum / data.length);
        setLevel(Math.min(1, rms * 4));
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // no-op
    }
  };

  const startTimer = () => {
    if (timerRef.current) window.clearInterval(timerRef.current);
    startedAtRef.current = Date.now();
    timerRef.current = window.setInterval(() => {
      setElapsed(accumulatedRef.current + (Date.now() - startedAtRef.current) / 1000);
    }, 250);
  };

  const stopTimer = () => {
    if (timerRef.current) { window.clearInterval(timerRef.current); timerRef.current = null; }
    accumulatedRef.current = accumulatedRef.current + (Date.now() - startedAtRef.current) / 1000;
    setElapsed(accumulatedRef.current);
  };

  const pickMime = (): string => {
    const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
    for (const c of candidates) {
      if ((window as any).MediaRecorder && MediaRecorder.isTypeSupported(c)) return c;
    }
    return '';
  };

  const startRecording = async () => {
    setPermError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      streamRef.current = stream;
      const mimeType = pickMime();
      const mr = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunksRef.current.push(e.data); };
      mr.onstop = () => {
        const type = mr.mimeType || mimeType || 'audio/webm';
        const b = new Blob(chunksRef.current, { type });
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        const url = URL.createObjectURL(b);
        setBlob(b);
        setPreviewUrl(url);
        setState('recorded');
        cleanupStream();
      };
      mediaRecorderRef.current = mr;
      accumulatedRef.current = 0;
      setElapsed(0);
      mr.start(1000);
      setState('recording');
      startTimer();
      startLevelMeter(stream);
    } catch (e: any) {
      setPermError(e?.name === 'NotAllowedError'
        ? 'Microphone permission was denied. Allow microphone access in your browser settings to record.'
        : `Could not start recording: ${e?.message || 'unknown error'}`);
      cleanupStream();
      setState('idle');
    }
  };

  const pauseRecording = () => {
    const mr = mediaRecorderRef.current;
    if (!mr || mr.state !== 'recording') return;
    mr.pause();
    stopTimer();
    setState('paused');
  };
  const resumeRecording = () => {
    const mr = mediaRecorderRef.current;
    if (!mr || mr.state !== 'paused') return;
    mr.resume();
    startTimer();
    setState('recording');
  };
  const stopRecording = () => {
    const mr = mediaRecorderRef.current;
    if (!mr) return;
    if (mr.state === 'recording') {
      accumulatedRef.current = accumulatedRef.current + (Date.now() - startedAtRef.current) / 1000;
      setElapsed(accumulatedRef.current);
      if (timerRef.current) { window.clearInterval(timerRef.current); timerRef.current = null; }
    }
    if (mr.state !== 'inactive') mr.stop();
  };
  const discardRecording = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setBlob(null);
    setElapsed(0);
    accumulatedRef.current = 0;
    chunksRef.current = [];
    setState('idle');
  };
  const handleUpload = async () => {
    if (!blob) return;
    await onUpload(blob, elapsed || null);
  };

  const isSecure = typeof window !== 'undefined' ? window.isSecureContext : true;
  const hasMediaApi = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof window !== 'undefined' && !!(window as any).MediaRecorder;
  const canRecord = isSecure && hasMediaApi;

  const handleFilePick = async (file: File | null) => {
    if (!file) return;
    setPermError(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const url = URL.createObjectURL(file);
    setBlob(file);
    setPreviewUrl(url);
    // try to read duration
    let dur: number | null = null;
    try {
      dur = await new Promise<number | null>((resolve) => {
        const a = new Audio();
        a.preload = 'metadata';
        a.onloadedmetadata = () => resolve(Number.isFinite(a.duration) ? a.duration : null);
        a.onerror = () => resolve(null);
        a.src = url;
      });
    } catch { /* ignore */ }
    setElapsed(dur || 0);
    accumulatedRef.current = dur || 0;
    setState('recorded');
  };

  return (
    <div className="space-y-3">
      {permError && <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">{permError}</div>}
      {!canRecord && state === 'idle' && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <div className="font-semibold">Live mic recording is unavailable on this connection.</div>
          <div className="mt-1 leading-relaxed">
            {!isSecure
              ? 'Browsers only allow microphone access on HTTPS or localhost. You opened this over plain HTTP on the network. Use "Upload audio file" below, or enable mic for this address in Chrome Android flags (see note), or open on the clinic PC (localhost).'
              : 'This browser does not support MediaRecorder. Use "Upload audio file" below.'}
          </div>
        </div>
      )}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
        <div className="flex flex-wrap items-center gap-3">
          {state === 'idle' || state === 'recorded' ? (
            <div className="flex items-center gap-2">
              <button onClick={startRecording} disabled={disabled || !canRecord} className="relative inline-flex h-14 w-14 items-center justify-center rounded-full bg-rose-600 text-white shadow-sm hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50" title={canRecord ? "Start recording" : "Microphone unavailable on this connection"}>
                <Mic size={24} />
              </button>
              <label className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium ${disabled ? 'opacity-50 pointer-events-none border-slate-200 bg-white text-slate-500' : 'border-teal-200 bg-white text-teal-800 hover:bg-teal-50'}`}>
                <AudioLines size={15} />
                Upload audio file
                <input
                  type="file"
                  accept="audio/*,.webm,.m4a,.mp3,.wav,.ogg,.mp4"
                  className="hidden"
                  disabled={disabled}
                  onChange={(e) => { const f = e.target.files?.[0] || null; void handleFilePick(f); e.currentTarget.value = ''; }}
                />
              </label>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button onClick={state === 'recording' ? pauseRecording : resumeRecording} className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-amber-500 text-white shadow-sm hover:bg-amber-600" title={state === 'recording' ? 'Pause' : 'Resume'}>
                {state === 'recording' ? <Pause size={20} /> : <Play size={20} className="ml-0.5" />}
              </button>
              <button onClick={stopRecording} className="relative inline-flex h-14 w-14 items-center justify-center rounded-full bg-slate-800 text-white shadow-sm hover:bg-slate-900" title="Stop recording">
                {state === 'recording' && <span className="record-pulse absolute inset-0 rounded-full" />}
                <Square size={20} className="relative" />
              </button>
            </div>
          )}

          <div className="min-w-[140px]">
            <div className="flex items-center gap-2">
              <div className={`text-2xl font-semibold tabular-nums ${state === 'recording' ? 'text-rose-700' : 'text-slate-800'}`}>{formatDuration(elapsed) || '0:00'}</div>
              {state === 'recording' && <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rose-700"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-600" />Recording</span>}
              {state === 'paused' && <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800">Paused</span>}
              {state === 'recorded' && <span className="inline-flex items-center rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-800">Ready to attach</span>}
            </div>
            <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-200">
              <div className="h-full rounded-full bg-teal-500 transition-all duration-100" style={{ width: `${state === 'recording' ? Math.max(6, level * 100) : state === 'paused' ? 6 : 0}%` }} />
            </div>
            <div className="mt-1 text-[11px] text-slate-500">{!canRecord ? (isSecure ? 'Recording not supported in this browser. Use "Upload audio file".' : 'Mic needs HTTPS on mobile. Use "Upload audio file" or open on the clinic PC (localhost).') : state === 'idle' ? 'Tap the mic to start, or upload an audio file.' : state === 'recorded' ? 'Review, then attach to this visit.' : 'Speak normally during the exam.'}</div>
          </div>
        </div>

        {previewUrl && blob && (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-white p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="text-xs font-medium text-slate-700">New recording ({formatDuration(elapsed) || 'audio'})</div>
              <div className="text-[11px] text-slate-500">{(blob.size / (1024 * 1024)).toFixed(2)} MB</div>
            </div>
            <audio controls src={previewUrl} className="w-full" preload="metadata" />
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button onClick={handleUpload} disabled={disabled} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"><Check size={15} /> Attach to visit</button>
              <button onClick={discardRecording} disabled={disabled} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"><Trash2 size={15} /> Discard</button>
              <span className="text-[11px] text-slate-500">Attach saves the recording so Gemini can transcribe it.</span>
            </div>
          </div>
        )}
      </div>

      {existingAudioUrl && (
        <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-medium text-teal-900"><AudioLines size={14} />Attached recording {existingAudioName ? <span className="font-normal text-teal-700">Â· {existingAudioName}</span> : null}</div>
            {existingDuration ? <span className="text-[11px] text-teal-700">{formatDuration(existingDuration)}</span> : null}
          </div>
          <audio controls src={existingAudioUrl} className="w-full" preload="metadata" />
          <p className="mt-2 text-[11px] text-teal-800/80">This recording will be sent to Gemini when you generate the SOAP note. You can record a new one to replace it.</p>
        </div>
      )}
    </div>
  );
}


