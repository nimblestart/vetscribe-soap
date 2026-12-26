import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Mic, Square, Pause, Play, Trash2, Plus, FileText, ChevronLeft, Loader2, AlertCircle,
  Stethoscope, AudioLines, Wand2, X, Check, Settings2, History, Clock3, FolderOpen
} from 'lucide-react';
import * as api from './lib/api';
import type { Visit, VisitMeta, ConfigResponse, SoapNote, SoapSectionKey } from './lib/types';
import { emptyTransfer } from './lib/types';
import { formatDateTime, statusLabel, statusTone, formatDuration, copyToClipboard, formatFullForAvimark } from './lib/format';
import { SoapTab, Field } from './components/SoapTab';

type Page = 'new' | 'history' | 'settings';

const inputCls = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none ring-teal-600/20 placeholder:text-slate-400 focus:border-teal-400 focus:ring-4';

export default function App() {
  const [config, setConfig] = useState<ConfigResponse | null>(null);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [page, setPage] = useState<Page>('new');
  const [visitStep, setVisitStep] = useState<1 | 2>(1);
  const [transcriptExpanded, setTranscriptExpanded] = useState(false);
  const [manualTranscriptOpen, setManualTranscriptOpen] = useState(false);
  const [notesExpanded, setNotesExpanded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [draft, setDraft] = useState<Visit | null>(null);
  const saveTimer = useRef<number | null>(null);
  const lastSavedRef = useRef<string>('');
  const patientIdRef = useRef<HTMLInputElement | null>(null);

  const showNotice = (msg: string) => { setNotice(msg); window.setTimeout(() => setNotice((n) => (n === msg ? null : n)), 2600); };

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
        }
      } catch (e: any) {
        setError(e.message || 'Failed to load app.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    setManualTranscriptOpen(false);
    setTranscriptExpanded(false);
    setNotesExpanded(false);
    if (!selectedId) { setDraft(null); return; }
    const v = visits.find((x) => x.id === selectedId);
    if (v) { setDraft(structuredClone(v)); lastSavedRef.current = serializeVisit(v); }
  }, [selectedId]); // eslint-disable-line

  const applyServerVisit = useCallback((v: Visit) => {
    setVisits((prev) => {
      const idx = prev.findIndex((x) => x.id === v.id);
      const next = idx === -1 ? [v, ...prev] : prev.map((x) => (x.id === v.id ? v : x));
      return next.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
    });
    setDraft(structuredClone(v));
    lastSavedRef.current = serializeVisit(v);
  }, []);

  const persistDraft = useCallback(async (d: Visit, silent = true) => {
    const serialized = serializeVisit(d);
    if (serialized === lastSavedRef.current) return;
    try {
      const saved = await api.updateVisit(d.id, {
        meta: d.meta, transcript: d.transcript, transcriptRaw: d.transcriptRaw, notes: d.notes || '', soap: d.soap, handoffText: d.handoffText,
        avimarkNotes: d.avimarkNotes, transfer: d.transfer, enteredBy: d.enteredBy, status: d.status, audioDurationSec: d.audioDurationSec,
      });
      lastSavedRef.current = serializeVisit(saved);
      setVisits((prev) => prev.map((v) => (v.id === saved.id ? { ...v, ...saved } : v)).sort((a,b)=>a.updatedAt<b.updatedAt?1:-1));
      if (!silent) showNotice('Saved');
    } catch (e: any) {
      if (!silent) setError(e.message || 'Save failed.');
    }
  }, []);

  const scheduleSave = useCallback((next: Visit) => {
    setDraft(next);
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => { void persistDraft(next, true); }, 900);
  }, [persistDraft]);

  const flushSave = useCallback(async () => {
    if (saveTimer.current) { window.clearTimeout(saveTimer.current); saveTimer.current = null; }
    if (draft) await persistDraft(draft, false);
  }, [draft, persistDraft]);

  useEffect(() => {
    const onVis = () => { if (document.visibilityState === 'hidden') void flushSave(); };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (saveTimer.current) { e.preventDefault(); e.returnValue = ''; }
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => { document.removeEventListener('visibilitychange', onVis); window.removeEventListener('beforeunload', onBeforeUnload); };
  }, [flushSave]);

  const handleCreate = async () => {
    // Validate the patient reference before starting another new visit.
    if (draft && !draft.meta.avimarkPatientId.trim()) {
      setError('Enter the AVImark Patient ID for the current visit before starting a new visit.');
      setPage('new');
      setVisitStep(1);
      patientIdRef.current?.focus();
      return;
    }
    try {
      setBusy('Creating visit…'); setError(null);
      const v = await api.createVisit();
      setVisits((prev) => [v, ...prev]);
      setSelectedId(v.id); setDraft(structuredClone(v)); lastSavedRef.current = serializeVisit(v);
      setPage('new'); setVisitStep(1);
      showNotice('New visit created. Enter the AVImark Patient ID to begin.');
    } catch (e: any) { setError(e.message || 'Could not create visit.'); }
    finally { setBusy(null); }
  };

  const handleLoadDemo = async () => {
    try {
      setBusy('Loading demo visit...'); setError(null);
      const v = await api.createDemoVisit();
      setVisits((prev) => [v, ...prev.filter((x) => x.id !== v.id)]);
      setSelectedId(v.id); setDraft(structuredClone(v)); lastSavedRef.current = serializeVisit(v);
      setPage('new'); setVisitStep(1);
      showNotice('Demo visit loaded. Review details, then generate a SOAP note.');
    } catch (e: any) { setError(e.message || 'Could not load demo visit.'); }
    finally { setBusy(null); }
  };

  const updateMeta = (patch: Partial<VisitMeta>) => { if (!draft) return; scheduleSave({ ...draft, meta: { ...draft.meta, ...patch } }); };
  const updateSoap = (patch: Partial<SoapNote>) => { if (!draft) return; scheduleSave({ ...draft, soap: { ...draft.soap, ...patch } }); };
  const updateSubjective = (patch: Partial<SoapNote['subjective']>) => { if (!draft) return; scheduleSave({ ...draft, soap: { ...draft.soap, subjective: { ...draft.soap.subjective, ...patch } } }); };
  const updateObjective = (patch: Partial<SoapNote['objective']>) => { if (!draft) return; scheduleSave({ ...draft, soap: { ...draft.soap, objective: { ...draft.soap.objective, ...patch } } }); };
  const updateAssessment = (index: number, patch: Partial<SoapNote['assessment'][number]>) => { if (!draft) return; const next = draft.soap.assessment.map((a,i)=> i===index?{...a,...patch}:a); scheduleSave({ ...draft, soap: { ...draft.soap, assessment: next } }); };
  const addAssessment = () => { if (!draft) return; scheduleSave({ ...draft, soap: { ...draft.soap, assessment: [...draft.soap.assessment, { problem:'', differentials:'', rationale:'' }] } }); };
  const removeAssessment = (index: number) => { if (!draft) return; const next = draft.soap.assessment.filter((_,i)=>i!==index); scheduleSave({ ...draft, soap: { ...draft.soap, assessment: next.length?next:[{problem:'',differentials:'',rationale:''}] } }); };
  const updatePlan = (index: number, patch: Partial<SoapNote['plan'][number]>) => { if (!draft) return; const next = draft.soap.plan.map((p,i)=> i===index?{...p,...patch}:p); scheduleSave({ ...draft, soap: { ...draft.soap, plan: next } }); };
  const addPlan = () => { if (!draft) return; scheduleSave({ ...draft, soap: { ...draft.soap, plan: [...draft.soap.plan, { problem:'', diagnostics:'', treatments:'', medications:'', clientEducation:'', followUp:'' }] } }); };
  const removePlan = (index: number) => { if (!draft) return; const next = draft.soap.plan.filter((_,i)=>i!==index); scheduleSave({ ...draft, soap: { ...draft.soap, plan: next.length?next:[{problem:'',diagnostics:'',treatments:'',medications:'',clientEducation:'',followUp:''}] } }); };

  const ensurePatientId = (): boolean => {
    if (!draft) return false;
    if (!draft.meta.avimarkPatientId.trim()) {
      setError('AVImark Patient ID (patient reference) is required before recording, uploading, or generating a SOAP note.');
      patientIdRef.current?.focus();
      return false;
    }
    return true;
  };

  const handleGenerate = async (section?: SoapSectionKey) => {
    if (!draft) return;
    if (!ensurePatientId()) return;
    setError(null);
    setBusy(section ? `regen-${section}` : 'generate');
    try {
      if (saveTimer.current) { window.clearTimeout(saveTimer.current); saveTimer.current = null; }
      const saved = await api.updateVisit(draft.id, { meta: draft.meta, transcript: draft.transcript, notes: draft.notes, soap: draft.soap, transfer: draft.transfer, handoffText: draft.handoffText });
      applyServerVisit(saved);
      const generated = await api.generateSoap(draft.id, { transcript: draft.transcript, notes: draft.notes, meta: draft.meta, model: config?.defaultModel, section, existingSoap: draft.soap });
      applyServerVisit(generated);
      if (!section) {
        setVisitStep(2);
        showNotice('SOAP note generated. Review each section before copying to AVImark.');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        showNotice(`${sectionLabel(section)} section regenerated.`);
      }
    } catch (e: any) {
      setError(e.message || 'Generation failed.');
      try { applyServerVisit(await api.getVisit(draft.id)); } catch { /* ignore */ }
    } finally { setBusy(null); }
  };

  const handleDelete = async (id: string) => {
    const v = visits.find((x) => x.id === id);
    const name = v?.meta.patientName || v?.meta.avimarkPatientId || 'this visit';
    if (!window.confirm(`Delete visit for ${name}? This removes the visit and its recording.`)) return;
    try {
      setBusy('Deleting…'); await api.deleteVisit(id);
      const nextList = visits.filter((x) => x.id !== id); setVisits(nextList);
      if (selectedId === id) {
        const next = nextList[0] || null; setSelectedId(next?.id ?? null); setDraft(next ? structuredClone(next) : null); lastSavedRef.current = next ? serializeVisit(next) : '';
      }
      showNotice('Visit deleted');
    } catch (e: any) { setError(e.message || 'Delete failed.'); }
    finally { setBusy(null); }
  };

  const handleUploadAudio = async (blob: Blob, durationSec: number | null) => {
    if (!draft) return;
    if (!draft.meta.avimarkPatientId.trim()) { setError('Enter the AVImark Patient ID before recording or uploading.'); throw new Error('missing patient id'); }
    setError(null); setBusy('Saving recording…');
    try {
      if (saveTimer.current) { window.clearTimeout(saveTimer.current); saveTimer.current = null; }
      await persistDraft(draft, true);
      const updated = await api.uploadAudio(draft.id, blob, durationSec);
      applyServerVisit(updated);
      showNotice('Recording saved to this visit.');
    } catch (e: any) { setError(e.message || 'Audio upload failed.'); throw e; }
    finally { setBusy(null); }
  };

  const handleCopy = async (text: string, label: string) => {
    const ok = await copyToClipboard(text);
    if (ok) showNotice(`${label} copied`);
    else setError('Could not copy to clipboard. Select and copy manually.');
  };

  const toggleTransfer = (section: SoapSectionKey, value: boolean) => {
    if (!draft) return;
    scheduleSave({ ...draft, transfer: { ...(draft.transfer || emptyTransfer()), [section]: value } });
  };

  const handleMarkCompleted = async () => {
    if (!draft) return;
    const t = draft.transfer || emptyTransfer();
    if (!(t.subjective && t.objective && t.assessment && t.plan)) { setError('Confirm all four sections are transferred before completing.'); return; }
    try {
      setBusy('Marking completed…');
      if (saveTimer.current) { window.clearTimeout(saveTimer.current); saveTimer.current = null; }
      await api.updateVisit(draft.id, { meta: draft.meta, transcript: draft.transcript, soap: draft.soap, transfer: draft.transfer, status: 'completed' });
      const updated = await api.updateVisit(draft.id, { status: 'completed' } as any);
      // use status endpoint via update fallback
      const final = await api.setVisitStatus(draft.id, 'completed');
      applyServerVisit(final);
      showNotice('Visit marked as completed.');
    } catch (e: any) { setError(e.message || 'Could not mark completed.'); }
    finally { setBusy(null); }
  };

  const openVisit = (id: string) => {
    setSelectedId(id);
    setPage('new');
    setVisitStep(1);
  };

  const navBtn = (p: Page, label: string, icon: React.ReactNode) => (
    <button onClick={() => { void flushSave(); setPage(p); }} className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${page===p ? 'bg-teal-50 text-teal-800 ring-1 ring-inset ring-teal-200' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}>
      {icon}{label}
    </button>
  );

  const hasPatientId = !!draft?.meta.avimarkPatientId.trim();
  const hasSource = !!draft && !!(draft.audioFile || draft.transcript.trim() || (draft.notes || '').trim());

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-[1400px] items-center gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-700 text-white"><Stethoscope size={18} /></div>
            <div>
              <h1 className="text-base font-semibold tracking-tight text-slate-900">VetScribe</h1>
              <p className="text-[11px] text-slate-500">Visit recording & SOAP notes</p>
            </div>
          </div>
          <nav className="ml-4 hidden items-center gap-1 md:flex">
            {navBtn('new', 'New Visit', <Mic size={15} />)}
            {navBtn('history', 'Visit History', <History size={15} />)}
            {navBtn('settings', 'Settings', <Settings2 size={15} />)}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <button onClick={handleLoadDemo} title="Load a sample visit" className="hidden rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 sm:inline-flex"><Wand2 size={13} /> Demo</button>
          </div>
        </div>
        <div className="mx-auto flex max-w-[1400px] gap-1 px-4 pb-2 md:hidden sm:px-6">
          {navBtn('new', 'New Visit', <Mic size={15} />)}
          {navBtn('history', 'History', <History size={15} />)}
          {navBtn('settings', 'Settings', <Settings2 size={15} />)}
        </div>
      </header>

      <div className="mx-auto max-w-[1400px] px-4 py-4 sm:px-6">
        {error && (
          <div className="mb-4 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            <AlertCircle size={18} className="mt-0.5 shrink-0" /><div className="flex-1">{error}</div>
            <button onClick={() => setError(null)} className="rounded p-1 hover:bg-red-100"><X size={16} /></button>
          </div>
        )}
        {notice && !error && (
          <div className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            <Check size={16} className="shrink-0" /><span>{notice}</span>
          </div>
        )}
        {busy && (
          <div className="mb-4 flex items-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-900">
            <Loader2 size={16} className="animate-spin" /><span>{busyLabel(busy)}</span>
          </div>
        )}

        {page === 'settings' && <SettingsPage config={config} />}

        {page === 'history' && (
          <HistoryPage visits={visits} loading={loading} onOpen={openVisit} onDelete={handleDelete} onNew={handleCreate} />
        )}

        {page === 'new' && (
          !draft ? (
            <div className="flex min-h-[420px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/60 p-8 text-center">
              <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-teal-50 text-teal-700 ring-1 ring-teal-200"><Stethoscope size={30} /></div>
              <h2 className="text-xl font-semibold text-slate-900">Start a new visit</h2>
              <p className="mt-2 max-w-lg text-sm text-slate-600">Create a visit, record the consultation, then generate a SOAP note for AVImark.</p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <button onClick={handleCreate} className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-teal-800"><Plus size={16} /> New visit</button>
                <button onClick={handleLoadDemo} className="inline-flex items-center gap-2 rounded-lg border border-teal-200 bg-white px-4 py-2.5 text-sm font-semibold text-teal-800 hover:bg-teal-50"><Wand2 size={16} /> Load demo</button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl font-semibold text-slate-900">{draft.meta.patientName || 'New visit'}</h2>
                    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${statusTone(draft.status)}`}>{statusLabel(draft.status)}</span>
                  </div>
                  <p className="mt-1 text-sm text-slate-500">
                    {draft.meta.avimarkPatientId ? `AVImark ID: ${draft.meta.avimarkPatientId}` : 'AVImark Patient ID required'}
                    {draft.meta.ownerName ? ` · Owner: ${draft.meta.ownerName}` : ''}
                    {draft.meta.reason ? ` · ${draft.meta.reason}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button onClick={() => { void flushSave(); }} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"><Check size={15} /> Save</button>
                  <button onClick={() => handleDelete(draft.id)} className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50"><Trash2 size={15} /> Delete</button>
                </div>
              </div>

              {/* Step indicator */}
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
                <button onClick={() => setVisitStep(1)} className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium ${visitStep===1 ? 'bg-teal-700 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}>
                  <span className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${visitStep===1 ? 'bg-white/20 text-white' : 'bg-white text-slate-600'}`}>1</span>
                  Record visit
                </button>
                <div className="h-px w-6 bg-slate-300" />
                <button onClick={() => setVisitStep(2)} className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium ${visitStep===2 ? 'bg-teal-700 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}>
                  <span className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${visitStep===2 ? 'bg-white/20 text-white' : 'bg-white text-slate-600'}`}>2</span>
                  Review SOAP
                </button>
                <span className="ml-auto hidden text-xs text-slate-500 sm:inline">{visitStep===1 ? 'Record, add notes, then generate.' : 'Review, edit, copy, and confirm transfer.'}</span>
              </div>

              {visitStep === 1 && (
                <>
                  <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                    <section className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
                      <h3 className="text-base font-semibold text-slate-900">Patient & visit</h3>
                      <p className="mt-1 text-xs text-slate-500">AVImark Patient ID is required. Other details are optional.</p>
                      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <label className="block sm:col-span-2">
                          <span className="mb-1 block text-xs font-medium text-slate-600">AVImark Patient ID / Reference <span className="text-red-600">*</span></span>
                          <input ref={patientIdRef} aria-invalid={!draft.meta.avimarkPatientId.trim()} className={`${inputCls} ${!draft.meta.avimarkPatientId.trim() ? 'border-amber-300 bg-amber-50/40' : ''}`} value={draft.meta.avimarkPatientId} onChange={(e) => updateMeta({ avimarkPatientId: e.target.value })} placeholder="e.g. 10482" />
                          {!draft.meta.avimarkPatientId.trim() && (
                            <span className="mt-1 block text-[11px] font-medium text-amber-700">Patient reference is required to start recording, upload audio, or generate a SOAP note.</span>
                          )}
                        </label>
                        <Field label="Patient name (optional)"><input className={inputCls} value={draft.meta.patientName} onChange={(e) => updateMeta({ patientName: e.target.value })} placeholder="e.g. Bella" /></Field>
                        <Field label="Owner name (optional)"><input className={inputCls} value={draft.meta.ownerName} onChange={(e) => updateMeta({ ownerName: e.target.value })} placeholder="e.g. Sarah Johnson" /></Field>
                        <div className="sm:col-span-2">
                          <Field label="Reason for visit (optional)"><input className={inputCls} value={draft.meta.reason} onChange={(e) => updateMeta({ reason: e.target.value })} placeholder="e.g. Vomiting, wellness exam" /></Field>
                        </div>
                      </div>
                    </section>

                    <section className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
                      <div className="mb-2">
                        <h3 className="text-base font-semibold text-slate-900">Consultation recording</h3>
                        <p className="text-xs text-slate-500">Record the visit or upload audio. Saved automatically when you stop.</p>
                      </div>
                      <Recorder
                        existingAudioUrl={draft.audioFile ? api.audioUrl(draft.id) : null}
                        existingAudioName={draft.audioOriginalName}
                        existingDuration={draft.audioDurationSec}
                        onUpload={handleUploadAudio}
                        disabled={!!busy}
                        canSave={!!draft.meta.avimarkPatientId.trim()}
                      />
                    </section>
                  </div>

                  <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                      <div className="min-w-0">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <label htmlFor="clinical-notes" className="block text-sm font-medium text-slate-800">Additional clinical notes (optional)</label>
                            <span className="text-[11px] text-slate-400">Manual staff notes</span>
                          </div>
                          <button type="button" onClick={() => setNotesExpanded((v) => !v)} className="text-xs font-medium text-teal-700 hover:underline">{notesExpanded ? 'Collapse' : 'Expand'}</button>
                        </div>
                        <textarea id="clinical-notes" className={`${inputCls} ${notesExpanded ? 'min-h-[300px]' : 'min-h-[110px]'} leading-relaxed`} value={draft.notes || ''} onChange={(e) => scheduleSave({ ...draft, notes: e.target.value })} placeholder="Observations, vitals, medications, treatments, or context not captured in audio..." />
                        <p className="mt-1 text-[11px] text-slate-500">Used as extra context during SOAP generation. Kept separate from the automatic transcript.</p>
                      </div>
                      <div className="min-w-0">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <label htmlFor="auto-transcript" className="block text-sm font-medium text-slate-800">Automatic transcript</label>
                            <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${draft.transcript?.trim() ? 'bg-teal-50 text-teal-700 ring-teal-200' : 'bg-slate-50 text-slate-500 ring-slate-200'}`}>
                              {draft.transcript?.trim() ? 'Auto-generated' : 'Awaiting recording'}
                            </span>
                          </div>
                          {(draft.transcript?.trim() || manualTranscriptOpen) && (
                            <button type="button" onClick={() => setTranscriptExpanded((v) => !v)} className="text-xs font-medium text-teal-700 hover:underline">{transcriptExpanded ? 'Collapse' : 'Expand'}</button>
                          )}
                        </div>
                        {!draft.transcript?.trim() && !manualTranscriptOpen ? (
                          <div className="flex min-h-[110px] flex-col items-start justify-center gap-2 rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-3">
                            <div className="flex items-center gap-2 text-sm text-slate-600"><AudioLines size={16} className="text-teal-700" /> Transcript will appear here after recording and transcription.</div>
                            <button type="button" onClick={() => setManualTranscriptOpen(true)} className="text-xs font-medium text-teal-700 hover:underline">Enter transcript manually</button>
                          </div>
                        ) : (
                          <>
                            <textarea id="auto-transcript" className={`${inputCls} ${transcriptExpanded ? 'min-h-[300px]' : 'min-h-[110px]'} leading-relaxed bg-slate-50`} value={draft.transcript || ''} onChange={(e) => scheduleSave({ ...draft, transcript: e.target.value })} placeholder="Paste or type a transcript here (optional fallback). Speaker labels like Dr: and Owner: are preserved." />
                            <p className="mt-1 text-[11px] text-slate-500">
                              {draft.transcript?.trim()
                                ? 'Auto-generated from the recording. Review and edit transcription errors; speaker labels (Dr, Owner) are preserved.'
                                : 'Optional manual fallback when audio recording is unavailable. Kept separate from clinical notes.'}
                            </p>
                          </>
                        )}
                      </div>
                    </div>
                  </section>

                  <div className="rounded-2xl border border-teal-200 bg-gradient-to-r from-teal-50 to-cyan-50 p-4 shadow-sm">
                    <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                      <div>
                        <div className="flex items-center gap-2">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-700 text-white"><Wand2 size={18} /></div>
                          <div>
                            <h3 className="text-base font-semibold text-slate-900">Generate SOAP note</h3>
                            <p className="text-sm text-slate-600">Uses the recording, transcript and additional notes. Review the generated note before copying it into AVImark.</p>
                          </div>
                        </div>
                        {!config?.hasGeminiKey && <p className="mt-2 text-xs text-amber-800">No Gemini API key configured. Generation will use a local demo fallback.</p>}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button onClick={() => handleGenerate()} disabled={!!busy || !hasSource || !hasPatientId} className="inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50">
                          {busy === 'generate' ? <Loader2 size={16} className="animate-spin" /> : <Wand2 size={16} />}
                          {busy === 'generate' ? 'Generating…' : 'Generate SOAP note'}
                        </button>
                      </div>
                    </div>
                    {!hasPatientId ? (
                      <p className="mt-2 text-xs text-amber-700">Enter an AVImark Patient ID above to enable recording and SOAP generation.</p>
                    ) : !hasSource ? (
                      <p className="mt-2 text-xs text-slate-600">Record or upload audio, enter a transcript, or add clinical notes to enable SOAP generation.</p>
                    ) : null}
                  </div>
                </>
              )}

              {visitStep === 2 && (
                <div className="space-y-4">
                  <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-5">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold text-slate-900">Review SOAP</h3>
                        <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${statusTone(draft.status)}`}>{statusLabel(draft.status)}</span>
                      </div>
                      <p className="mt-1 text-sm text-slate-500">
                        {draft.meta.patientName || 'Unnamed patient'} {draft.meta.avimarkPatientId ? `(AVImark ID: ${draft.meta.avimarkPatientId})` : ''} ? Recording: {draft.audioDurationSec ? formatDuration(draft.audioDurationSec) : (draft.audioFile ? 'attached' : 'none')}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button onClick={() => setVisitStep(1)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"><ChevronLeft size={15} /> Back to recording/details</button>
                    </div>
                  </div>

                  <SoapTab
                    draft={draft}
                    onSubjective={updateSubjective}
                    onObjective={updateObjective}
                    onAssessment={updateAssessment}
                    addAssessment={addAssessment}
                    removeAssessment={removeAssessment}
                    onPlan={updatePlan}
                    addPlan={addPlan}
                    removePlan={removePlan}
                    onSoap={updateSoap}
                    onGenerate={() => handleGenerate()}
                    onRegenerateSection={(section) => handleGenerate(section)}
                    onCopy={handleCopy}
                    onToggleTransfer={toggleTransfer}
                    onMarkCompleted={handleMarkCompleted}
                    busy={busy}
                  />
                </div>
              )}
            </div>
          )
        )}
      </div>
    </div>
  );
}
function sectionLabel(s: SoapSectionKey): string {
  return ({ subjective: 'Subjective', objective: 'Objective', assessment: 'Assessment', plan: 'Plan' } as any)[s] || s;
}
function busyLabel(busy: string): string {
  if (busy === 'generate') return 'Generating SOAP note with Gemini…';
  if (busy.startsWith('regen-')) return `Regenerating ${sectionLabel(busy.replace('regen-','') as SoapSectionKey)} section…`;
  if (busy === 'Saving recording…') return 'Saving recording to visit…';
  return busy;
}

function serializeVisit(v: Visit): string {
  return JSON.stringify({
    meta: v.meta,
    transcript: v.transcript,
    transcriptRaw: v.transcriptRaw,
    notes: (v as any).notes || '',
    soap: v.soap,
    handoffText: v.handoffText,
    avimarkNotes: v.avimarkNotes,
    transfer: v.transfer,
    enteredBy: v.enteredBy,
    status: v.status,
  });
}

function SettingsPage({ config }: { config: ConfigResponse | null }) {
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-900">Settings</h2>
        <p className="mt-1 text-sm text-slate-600">Configuration for this VetScribe instance.</p>
        <dl className="mt-5 divide-y divide-slate-100 text-sm">
          <div className="flex items-center justify-between gap-4 py-3"><dt className="text-slate-600">Clinic</dt><dd className="font-medium text-slate-900">{config?.clinicName || 'Small Animal Clinic'}</dd></div>
          <div className="flex items-center justify-between gap-4 py-3"><dt className="text-slate-600">Gemini API key</dt><dd className={config?.hasGeminiKey ? 'font-medium text-emerald-700' : 'font-medium text-amber-700'}>{config?.hasGeminiKey ? 'Configured' : 'Not configured (demo fallback)'}</dd></div>
          <div className="flex items-center justify-between gap-4 py-3"><dt className="text-slate-600">Gemini model</dt><dd className="font-medium text-slate-900">{config?.defaultModel || 'gemini-3.5-flash-lite'}</dd></div>
        </dl>
        <p className="mt-4 text-xs text-slate-500">Set <code className="rounded bg-slate-100 px-1">GEMINI_API_KEY</code> in the server environment (Render: Environment variables). Optional: <code className="rounded bg-slate-100 px-1">GEMINI_MODEL</code>.</p>
      </div>
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
        <h3 className="text-sm font-semibold text-slate-900">Workflow</h3>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-slate-600">
          <li>Create a visit and enter the AVImark Patient ID.</li>
          <li>Record the consultation (or upload audio) and add any notes.</li>
          <li>Generate the SOAP note, review/edit each section.</li>
          <li>Copy each section into AVImark, then mark it transferred.</li>
          <li>When all four sections are transferred, mark the visit completed.</li>
        </ol>
        <p className="mt-3 text-xs text-slate-500">AVImark is separate — there is no automatic integration. Copy/paste is manual by design.</p>
      </div>
    </div>
  );
}

function HistoryPage({ visits, loading, onOpen, onDelete, onNew }: { visits: Visit[]; loading: boolean; onOpen: (id: string) => void; onDelete: (id: string) => void; onNew: () => void; }) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Visit history</h2>
          <p className="text-sm text-slate-600">Reopen a visit to review audio, notes, SOAP, and transfer status.</p>
        </div>
        <button onClick={onNew} className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3 py-2 text-sm font-semibold text-white hover:bg-teal-800"><Plus size={15} /> New visit</button>
      </div>
      <div className="rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500"><Loader2 size={16} className="animate-spin" /> Loading…</div>
        ) : visits.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">No visits yet.</div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {visits.map((v) => (
              <li key={v.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">{v.meta.patientName || 'Unnamed patient'}</span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">AVImark ID: {v.meta.avimarkPatientId || '?'}</span>
                    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${statusTone(v.status)}`}>{statusLabel(v.status)}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500">
                    <span>{formatDateTime(v.createdAt)}</span>
                    <span>Recording: {v.audioDurationSec ? formatDuration(v.audioDurationSec) : (v.audioFile ? 'attached' : 'none')}</span>
                    <span>Transferred: {(['subjective','objective','assessment','plan'] as const).filter(k=>v.transfer?.[k]).length}/4</span>
                    {v.meta.reason ? <span className="truncate">{v.meta.reason}</span> : null}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => onOpen(v.id)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"><FolderOpen size={15} /> Open</button>
                  <button onClick={() => onDelete(v.id)} className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50"><Trash2 size={15} /></button>
                </div>
              </li>
            ))}
          </ul>
        )}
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
  canSave: boolean;
}) {
  const { existingAudioUrl, existingAudioName, existingDuration, onUpload, disabled, canSave } = props;
  const [state, setState] = useState<'idle' | 'recording' | 'paused' | 'recorded' | 'saving'>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [permError, setPermError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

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
    } catch { /* no-op */ }
  };

  const startTimer = () => { if (timerRef.current) window.clearInterval(timerRef.current); startedAtRef.current = Date.now(); timerRef.current = window.setInterval(() => { setElapsed(accumulatedRef.current + (Date.now() - startedAtRef.current) / 1000); }, 250); };
  const stopTimer = () => { if (timerRef.current) { window.clearInterval(timerRef.current); timerRef.current = null; } accumulatedRef.current = accumulatedRef.current + (Date.now() - startedAtRef.current) / 1000; setElapsed(accumulatedRef.current); };

  const pickMime = (): string => { const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']; for (const c of candidates) { if ((window as any).MediaRecorder && MediaRecorder.isTypeSupported(c)) return c; } return ''; };

  const doUpload = async (b: Blob, duration: number | null) => {
    setState('saving'); setSavedMsg(null);
    try {
      await onUpload(b, duration);
      setSavedMsg('Recording saved to this visit.');
      setState('idle');
      // keep a local preview? clear blob to reduce confusion; saved audio shows below
      if (previewUrl) { URL.revokeObjectURL(previewUrl); }
      setPreviewUrl(null); setBlob(null); setElapsed(0); accumulatedRef.current = 0; chunksRef.current = [];
    } catch {
      setState('recorded'); // allow retry
    }
  };

  const startRecording = async () => {
    if (!canSave) { setPermError('Enter the AVImark Patient ID before recording.'); return; }
    setPermError(null); setSavedMsg(null);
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
        setBlob(b); setPreviewUrl(url); setState('recorded');
        cleanupStream();
        // Auto-save/auto-associate to the active visit (no separate attach step)
        void doUpload(b, accumulatedRef.current || null);
      };
      mediaRecorderRef.current = mr;
      accumulatedRef.current = 0; setElapsed(0);
      mr.start(1000);
      setState('recording');
      startTimer();
      startLevelMeter(stream);
    } catch (e: any) {
      setPermError(e?.name === 'NotAllowedError' ? 'Microphone permission was denied. Allow microphone access in your browser settings to record.' : `Could not start recording: ${e?.message || 'unknown error'}`);
      cleanupStream(); setState('idle');
    }
  };

  const pauseRecording = () => { const mr = mediaRecorderRef.current; if (!mr || mr.state !== 'recording') return; mr.pause(); stopTimer(); setState('paused'); };
  const resumeRecording = () => { const mr = mediaRecorderRef.current; if (!mr || mr.state !== 'paused') return; mr.resume(); startTimer(); setState('recording'); };
  const stopRecording = () => { const mr = mediaRecorderRef.current; if (!mr) return; if (mr.state === 'recording') { accumulatedRef.current = accumulatedRef.current + (Date.now() - startedAtRef.current) / 1000; setElapsed(accumulatedRef.current); if (timerRef.current) { window.clearInterval(timerRef.current); timerRef.current = null; } } if (mr.state !== 'inactive') mr.stop(); };
  const discardRecording = () => { if (state === 'recording' || state === 'paused') { if (!window.confirm('Discard the recording in progress?')) return; try { mediaRecorderRef.current?.stop(); } catch {} cleanupStream(); } if (previewUrl) URL.revokeObjectURL(previewUrl); setPreviewUrl(null); setBlob(null); setElapsed(0); accumulatedRef.current = 0; chunksRef.current = []; setState('idle'); };

  const isSecure = typeof window !== 'undefined' ? window.isSecureContext : true;
  const hasMediaApi = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof window !== 'undefined' && !!(window as any).MediaRecorder;
  const canRecord = isSecure && hasMediaApi;

  const handleFilePick = async (file: File | null) => {
    if (!file) return;
    if (!canSave) { setPermError('Enter the AVImark Patient ID before uploading.'); return; }
    setPermError(null); setSavedMsg(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const url = URL.createObjectURL(file); setBlob(file); setPreviewUrl(url);
    let dur: number | null = null;
    try { dur = await new Promise<number | null>((resolve) => { const a = new Audio(); a.preload = 'metadata'; a.onloadedmetadata = () => resolve(Number.isFinite(a.duration) ? a.duration : null); a.onerror = () => resolve(null); a.src = url; }); } catch { /* ignore */ }
    setElapsed(dur || 0); accumulatedRef.current = dur || 0; setState('recorded');
    await doUpload(file, dur);
  };

  return (
    <div className="space-y-2">
      {permError && <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">{permError}</div>}
      {savedMsg && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{savedMsg}</div>}
      {!canRecord && state === 'idle' && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <div className="font-semibold">Live mic recording is unavailable on this connection.</div>
          <div className="mt-1 leading-relaxed">{!isSecure ? 'Microphone requires HTTPS or localhost. Use "Upload audio file" below, or open on the clinic PC (localhost).' : 'This browser does not support MediaRecorder. Use "Upload audio file" below.'}</div>
        </div>
      )}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
          {state === 'idle' || state === 'recorded' || state === 'saving' ? (
            <div className="flex flex-wrap items-center gap-3">
              <button onClick={startRecording} disabled={disabled || !canRecord || state === 'saving' || !canSave} className={`relative inline-flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-rose-600 text-white shadow-sm hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50 ${canSave && canRecord && !disabled ? 'ring-4 ring-rose-100' : ''}`} title={!canSave ? 'Enter the AVImark Patient ID first' : canRecord ? 'Start recording' : 'Microphone unavailable'} aria-label="Start recording">
                <Mic size={26} />
              </button>
              <label className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${(disabled || state==='saving' || !canSave) ? 'pointer-events-none border-slate-200 bg-white text-slate-500 opacity-50' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>
                <AudioLines size={14} /> Upload audio file
                <input type="file" accept="audio/*,.webm,.m4a,.mp3,.wav,.ogg,.mp4" className="hidden" disabled={disabled || state==='saving' || !canSave} onChange={(e) => { const f = e.target.files?.[0] || null; void handleFilePick(f); e.currentTarget.value = ''; }} />
              </label>
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <button onClick={state === 'recording' ? pauseRecording : resumeRecording} className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-amber-500 text-white shadow-sm hover:bg-amber-600" title={state === 'recording' ? 'Pause' : 'Resume'} aria-label={state === 'recording' ? 'Pause recording' : 'Resume recording'}>
                {state === 'recording' ? <Pause size={20} /> : <Play size={20} className="ml-0.5" />}
              </button>
              <button onClick={stopRecording} className="relative inline-flex h-16 w-16 items-center justify-center rounded-full bg-slate-800 text-white shadow-sm hover:bg-slate-900" title="Stop and save recording" aria-label="Stop recording">
                {state === 'recording' && <span className="record-pulse absolute inset-0 rounded-full" />}
                <Square size={22} className="relative" />
              </button>
            </div>
          )}

          <div className="min-w-[150px] max-w-full">
            <div className="flex items-center gap-2">
              <div className={`text-2xl font-semibold tabular-nums ${state === 'recording' ? 'text-rose-700' : 'text-slate-800'}`}>{formatDuration(elapsed) || '0:00'}</div>
              {state === 'recording' && <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rose-700"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-600" />Recording</span>}
              {state === 'paused' && <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800">Paused</span>}
              {state === 'saving' && <span className="inline-flex items-center gap-1 rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-teal-800"><Loader2 size={10} className="animate-spin" />Saving</span>}
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
              <div className="h-full rounded-full bg-teal-500 transition-all duration-100" style={{ width: `${state === 'recording' ? Math.max(6, level * 100) : state === 'paused' ? 6 : 0}%` }} />
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              {state === 'recording' ? 'Recording — tap stop to save.' : state === 'paused' ? 'Paused. Resume or stop to save.' : state === 'saving' ? 'Saving recording to this visit…' : !canSave ? 'Enter the AVImark Patient ID to enable recording.' : 'Tap the mic to start, or upload an audio file.'}
            </div>
          </div>

          {(state === 'recording' || state === 'paused') && (
            <button onClick={discardRecording} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"><Trash2 size={14} /> Discard</button>
          )}
        </div>
      </div>

      {existingAudioUrl && (
        <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-3">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-medium text-teal-900"><AudioLines size={14} />Saved recording {existingAudioName ? <span className="font-normal text-teal-700">· {existingAudioName}</span> : null}</div>
            {existingDuration ? <span className="text-[11px] text-teal-700">{formatDuration(existingDuration)}</span> : null}
          </div>
          <audio controls src={existingAudioUrl} className="w-full" preload="metadata" />
          <p className="mt-1 text-[11px] text-teal-800/80">Recording is saved to this visit. You can record again to replace it.</p>
        </div>
      )}
    </div>
  );
}
