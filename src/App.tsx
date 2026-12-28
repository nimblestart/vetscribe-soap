import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Mic, Square, Pause, Play, Trash2, Plus, ChevronDown, ChevronUp, Loader2, AlertCircle,
  AudioLines, Wand2, X, Check, Settings2, History, FolderOpen, Menu, FileText, Save,
  Upload
} from 'lucide-react';
import * as api from './lib/api';
import type { Visit, VisitMeta, ConfigResponse, SoapNote, SoapSectionKey } from './lib/types';
import { emptyTransfer } from './lib/types';
import { formatDateTime, statusLabel, statusTone, formatDuration, copyToClipboard, formatFullForAvimark, formatDateOnly } from './lib/format';
import { SoapTab, Field } from './components/SoapTab';

type Page = 'new' | 'history' | 'settings';
type VisitStep = 1 | 2; // 1 record, 2 review/copy

const inputCls = 'w-full rounded-[10px] border border-[#D7E3EA] bg-white px-3.5 py-2.5 text-sm text-[#051933] outline-none transition placeholder:text-[#7A8C9D] focus:border-[#00E5FF] focus:ring-4 focus:ring-[#00E5FF]/20';
const cardCls = 'rounded-2xl border border-[#D7E3EA] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]';

export default function App() {
  const [config, setConfig] = useState<ConfigResponse | null>(null);
  const [page, setPage] = useState<Page>('new');
  const [visitStep, setVisitStep] = useState<VisitStep>(1);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [visitsLoading, setVisitsLoading] = useState(false);
  const [draft, setDraft] = useState<Visit | null>(null);
  const draftRef = useRef<Visit | null>(null);
  draftRef.current = draft;
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err' | 'warn'; text: string } | null>(null);
  const [genError, setGenError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [patientDetailsOpen, setPatientDetailsOpen] = useState(false);
  const [clinicalNotesOpen, setClinicalNotesOpen] = useState(false);
  const [transcriptExpanded, setTranscriptExpanded] = useState(false);
  const [manualTranscriptMode, setManualTranscriptMode] = useState(false);
  const saveTimer = useRef<number | null>(null);
  const lastSavedSnapshot = useRef<string>('');
  const pendingPatch = useRef<Record<string, unknown>>({});
  const noticeTimer = useRef<number | null>(null);

  const showNotice = (kind: 'ok' | 'err' | 'warn', text: string, ms = 3500) => {
    setNotice({ kind, text });
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), ms);
  };

  const showGenError = (text: string) => {
    setGenError(text);
    showNotice('err', text, 12000);
  };

  useEffect(() => { api.getConfig().then(setConfig).catch(() => {}); }, []);
  const refreshVisits = useCallback(async () => {
    setVisitsLoading(true);
    try { setVisits(await api.listVisits()); } catch (e: any) { showNotice('err', e.message || 'Could not load visits'); }
    finally { setVisitsLoading(false); }
  }, []);
  useEffect(() => { void refreshVisits(); }, [refreshVisits]);
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => { if (saveTimer.current) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, []);

  const snapshot = (v: Visit | null) => {
    if (!v) return '';
    return JSON.stringify({ meta: v.meta, transcript: v.transcript, transcriptRaw: v.transcriptRaw, notes: (v as any).notes || '', soap: v.soap, handoffText: v.handoffText, avimarkNotes: v.avimarkNotes, transfer: v.transfer, enteredBy: v.enteredBy, status: v.status });
  };

  const flushSave = useCallback(async () => {
    if (!draft) return;
    const patch = pendingPatch.current;
    pendingPatch.current = {};
    if (Object.keys(patch).length === 0) return;
    const snapNow = snapshot(draft);
    if (snapNow === lastSavedSnapshot.current) return;
    setSaveState('saving');
    try {
      const updated = await api.updateVisit(draft.id, patch as any);
      setDraft(updated);
      lastSavedSnapshot.current = snapshot(updated);
      setSaveState('saved');
      setVisits((prev) => prev.map((v) => (v.id === updated.id ? updated : v)));
    } catch (e: any) {
      setSaveState('error');
      showNotice('err', `Auto-save failed: ${e.message || 'unknown error'}`);
    }
  }, [draft]);

  const scheduleSave = useCallback((patch: Record<string, unknown>) => {
    pendingPatch.current = { ...pendingPatch.current, ...patch };
    setSaveState('saving');
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => { saveTimer.current = null; void flushSave(); }, 900);
  }, [flushSave]);

  useEffect(() => () => { if (saveTimer.current) window.clearTimeout(saveTimer.current); }, []);

  const openVisit = async (id: string) => {
    try { if (saveTimer.current) { window.clearTimeout(saveTimer.current); saveTimer.current = null; await flushSave(); } } catch {}
    setBusy('Loading visit…');
    try {
      const v = await api.getVisit(id);
      setDraft(v);
      lastSavedSnapshot.current = snapshot(v);
      setPage('new'); setVisitStep(1); setSaveState('idle'); setNotice(null); setGenError(null);
      setPatientDetailsOpen(false); setClinicalNotesOpen(!!(v.notes || '').trim()); setTranscriptExpanded(false); setManualTranscriptMode(false);
    } catch (e: any) { showNotice('err', e.message || 'Could not open visit'); }
    finally { setBusy(null); }
  };

  const startNewVisit = async () => {
    // If the current visit is still blank, reset the workspace instead of creating
    // another empty visit record.
    const blankDraft = draft && !draft.meta.avimarkPatientId.trim() && !draft.audioFile && !draft.transcript.trim()
      && !(draft.notes || '').trim() && !hasAnySoapContent(draft.soap);
    if (blankDraft) {
      setPage('new'); setVisitStep(1); setSaveState('idle'); setNotice(null); setGenError(null);
      setPatientDetailsOpen(false); setClinicalNotesOpen(false); setTranscriptExpanded(false); setManualTranscriptMode(false);
      setMobileMenuOpen(false);
      return;
    }
    try { if (saveTimer.current) { window.clearTimeout(saveTimer.current); saveTimer.current = null; await flushSave(); } } catch {}
    setBusy('Creating visit…');
    try {
      const v = await api.createVisit();
      setDraft(v);
      lastSavedSnapshot.current = snapshot(v);
      setVisits((prev) => [v, ...prev.filter((x) => x.id !== v.id)]);
      setPage('new'); setVisitStep(1); setSaveState('idle'); setNotice(null); setGenError(null);
      setPatientDetailsOpen(false); setClinicalNotesOpen(false); setTranscriptExpanded(false); setManualTranscriptMode(false);
    } catch (e: any) { showNotice('err', e.message || 'Could not create visit'); }
    finally { setBusy(null); }
  };

  const loadDemo = async () => {
    try { if (saveTimer.current) { window.clearTimeout(saveTimer.current); saveTimer.current = null; await flushSave(); } } catch {}
    setBusy('Loading demo…');
    try {
      const v = await api.createDemoVisit();
      setDraft(v);
      lastSavedSnapshot.current = snapshot(v);
      setVisits((prev) => [v, ...prev.filter((x) => x.id !== v.id)]);
      setPage('new'); setVisitStep(1); setSaveState('idle'); setNotice(null); setGenError(null);
      setPatientDetailsOpen(true); setClinicalNotesOpen(!!(v.notes || '').trim()); setTranscriptExpanded(false); setManualTranscriptMode(false);
      showNotice('ok', 'Demo visit loaded.');
    } catch (e: any) { showNotice('err', e.message || 'Could not load demo'); }
    finally { setBusy(null); }
  };

  const deleteVisit = async (id: string) => {
    if (!window.confirm('Delete this visit? This removes the note and any attached audio.')) return;
    try {
      await api.deleteVisit(id);
      setVisits((prev) => prev.filter((v) => v.id !== id));
      if (draft?.id === id) { setDraft(null); setPage('history'); }
      showNotice('ok', 'Visit deleted.');
    } catch (e: any) { showNotice('err', e.message || 'Could not delete visit'); }
  };

  const updateMeta = (patch: Partial<VisitMeta>) => {
    if (!draft) return;
    const nextMeta = { ...draft.meta, ...patch };
    if ('avimarkPatientId' in patch) nextMeta.avimarkPatientId = String(patch.avimarkPatientId || '').trim();
    const next = { ...draft, meta: nextMeta };
    setDraft(next);
    scheduleSave({ meta: nextMeta });
  };
  const updateDraft = (patch: Partial<Visit>) => {
    if (!draft) return;
    const next = { ...draft, ...patch } as Visit;
    setDraft(next);
    const p: Record<string, unknown> = {};
    if ('notes' in patch) p.notes = (patch as any).notes;
    if ('transcript' in patch) p.transcript = patch.transcript;
    if ('transcriptRaw' in patch) p.transcriptRaw = patch.transcriptRaw;
    if ('handoffText' in patch) p.handoffText = patch.handoffText;
    if ('avimarkNotes' in patch) p.avimarkNotes = patch.avimarkNotes;
    if ('enteredBy' in patch) p.enteredBy = patch.enteredBy;
    scheduleSave(p);
  };
  const updateSoap = (soap: SoapNote) => { if (!draft) return; const next = { ...draft, soap }; setDraft(next); scheduleSave({ soap }); };
  const updateTransfer = (transfer: Visit['transfer']) => { if (!draft) return; const next = { ...draft, transfer }; setDraft(next); scheduleSave({ transfer }); };

  const handleTranscribe = async () => {
    if (!draft) return;
    const idErr = validatePatientId(draft.meta.avimarkPatientId);
    if (idErr) { showGenError(idErr); return; }
    if (!draft.audioFile) { showGenError('Save a recording before transcribing.'); return; }
    if (saveTimer.current) { window.clearTimeout(saveTimer.current); saveTimer.current = null; await flushSave(); }
    setGenError(null);
    setBusy('Transcribing…');
    try {
      const visit = await api.transcribeAudio(draft.id);
      const current = draftRef.current || draft;
      const merged: Visit = visit.id === current.id ? { ...current, transcript: visit.transcript, status: visit.status, error: null } : visit;
      setDraft(merged); lastSavedSnapshot.current = snapshot(merged);
      setVisits((prev) => prev.map((v) => (v.id === visit.id ? visit : v)));
      setManualTranscriptMode(false);
      showNotice('ok', 'Transcript ready. Review it before generating SOAP.');
    } catch (e: any) { showGenError(e.message || 'Transcription failed'); }
    finally { setBusy(null); }
  };

  const handleGenerate = async () => {
    if (!draft) return;
    const idErr = validatePatientId(draft.meta.avimarkPatientId);
    if (idErr) { showGenError(idErr); return; }
    if (!draft.audioFile && !draft.transcript.trim() && !(draft.notes || '').trim()) { showGenError('Add a recording, transcript, or clinical notes before generating a SOAP note.'); return; }
    if (saveTimer.current) { window.clearTimeout(saveTimer.current); saveTimer.current = null; await flushSave(); }
    setGenError(null);
    setBusy('generate');
    try {
      const res: any = await api.generateSoap(draft.id, { transcript: draft.transcript, notes: (draft as any).notes || '', meta: draft.meta });
      const visit: Visit = res.visit ?? res;
      const warning: string | undefined = res.warning;
      setDraft(visit); lastSavedSnapshot.current = snapshot(visit);
      setVisits((prev) => prev.map((v) => (v.id === visit.id ? visit : v)));
      setVisitStep(2);
      if (warning) showNotice('warn', warning, 6000); else showNotice('ok', 'SOAP note generated. Review and edit before copying into AVImark.');
    } catch (e: any) { showGenError(e.message || 'SOAP generation failed'); }
    finally { setBusy(null); }
  };

  const handleRegenerateSection = async (section: SoapSectionKey) => {
    if (!draft) return;
    if (saveTimer.current) { window.clearTimeout(saveTimer.current); saveTimer.current = null; await flushSave(); }
    setBusy(`regen-${section}`);
    try {
      const res: any = await api.generateSoap(draft.id, { section, existingSoap: draft.soap, transcript: draft.transcript, notes: (draft as any).notes || '', meta: draft.meta });
      const visit: Visit = res.visit ?? res;
      const warning: string | undefined = res.warning;
      setDraft(visit); lastSavedSnapshot.current = snapshot(visit);
      setVisits((prev) => prev.map((v) => (v.id === visit.id ? visit : v)));
      if (warning) showNotice('warn', warning, 6000); else showNotice('ok', `${sectionLabel(section)} regenerated.`);
    } catch (e: any) { showGenError(e.message || 'Regeneration failed'); }
    finally { setBusy(null); }
  };

  const handleCopy = async (text: string, label: string) => {
    const ok = await copyToClipboard(text);
    if (ok) showNotice('ok', `${label} copied to clipboard.`); else showNotice('err', 'Could not copy to clipboard.');
  };

  const markCompleted = async () => {
    if (!draft) return;
    if (!(draft.transfer.subjective && draft.transfer.objective && draft.transfer.assessment && draft.transfer.plan)) { showNotice('warn', 'Mark all four SOAP sections as transferred before completing the visit.'); return; }
    const next = { ...draft, status: 'completed' as const, completedAt: new Date().toISOString() };
    setDraft(next); scheduleSave({ status: next.status, completedAt: next.completedAt });
    showNotice('ok', 'Visit marked completed.');
  };

  const handleAudioUpload = async (file: Blob, durationSec: number | null) => {
    if (!draft) return;
    const idErr = validatePatientId(draft.meta.avimarkPatientId);
    if (idErr) { showNotice('err', idErr); throw new Error(idErr); }
    if (saveTimer.current) { window.clearTimeout(saveTimer.current); saveTimer.current = null; await flushSave(); }
    setBusy('Saving recording…');
    try {
      const updated = await api.uploadAudio(draft.id, file, durationSec);
      const current = draftRef.current || draft;
      const merged: Visit = current.id === updated.id ? {
        ...current,
        audioFile: updated.audioFile,
        audioOriginalName: updated.audioOriginalName,
        audioMimeType: updated.audioMimeType,
        audioDurationSec: updated.audioDurationSec,
        status: updated.status,
        error: updated.error,
        updatedAt: updated.updatedAt,
      } : updated;
      setDraft(merged); lastSavedSnapshot.current = snapshot(updated);
      setVisits((prev) => prev.map((v) => (v.id === updated.id ? updated : v)));
      showNotice('ok', 'Recording attached to visit.');
    } catch (e: any) { showNotice('err', e.message || 'Audio upload failed'); throw e; }
    finally { setBusy(null); }
  };

  const navTo = async (p: Page) => { try { if (saveTimer.current) { window.clearTimeout(saveTimer.current); saveTimer.current = null; await flushSave(); } } catch {} setPage(p); setMobileMenuOpen(false); if (p === 'history') void refreshVisits(); };

  const hasPatientId = !!draft?.meta.avimarkPatientId.trim();
  const hasSource = !!draft && !!(draft.audioFile || draft.transcript.trim() || (draft.notes || '').trim());
  const canGenerate = hasPatientId && hasSource;
  const copyStepReady = !!draft && (draft.status === 'soap_ready' || draft.status === 'entered' || draft.status === 'completed' || hasAnySoapContent(draft.soap));
  const genErrorBanner = genError ? (
    <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
      <AlertCircle size={16} className="mt-0.5 shrink-0" />
      <div className="flex-1 leading-relaxed">{genError}</div>
      <button type="button" onClick={() => setGenError(null)} aria-label="Dismiss error" className="shrink-0 text-red-600 hover:text-red-900"><X size={15} /></button>
    </div>
  ) : null;
  const transcribeBtn = draft?.audioFile ? (
    <button type="button" onClick={() => void handleTranscribe()} disabled={!!busy || !hasPatientId}
      className="inline-flex items-center gap-2 rounded-lg border border-[#D7E3EA] bg-white px-3 py-2 text-sm font-medium text-[#051933] hover:bg-[#F6FAFB] disabled:cursor-not-allowed disabled:opacity-50">
      {busy === 'Transcribing…' ? <Loader2 size={15} className="animate-spin" /> : <AudioLines size={15} />}
      {busy === 'Transcribing…' ? 'Transcribing…' : 'Transcribe recording'}
    </button>
  ) : null;

  return (
    <div className="min-h-screen bg-[#F6FAFB] text-[#051933]">
      {/* Mobile header */}
      <header className="sticky top-0 z-40 border-b border-[#D7E3EA] bg-white/95 backdrop-blur xl:hidden">
        <div className="flex items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img src="/icon.svg" alt="AUDORA logo" className="h-9 w-9 shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-[15px] font-semibold tracking-tight text-[#051933]">AUDORA</h1>
                {page === 'new' && draft && <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${statusTone(draft.status)}`}>{statusLabel(draft.status)}</span>}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {page === 'new' && draft ? (
              <>
                <button onClick={() => { void flushSave(); showNotice('ok','Saved.'); }} className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#D7E3EA] bg-white text-[#5B6D7E] hover:bg-[#F6FAFB]" aria-label="Save"><Save size={16} /></button>
                <button onClick={() => void deleteVisit(draft.id)} className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#F1CACA] bg-white text-[#DC4545] hover:bg-[#FFF7F7]" aria-label="Delete"><Trash2 size={16} /></button>
              </>
            ) : page !== 'new' ? (
              <button onClick={() => void startNewVisit()} className="inline-flex items-center gap-1.5 rounded-lg bg-[#008DA6] px-3 py-2 text-sm font-semibold text-white"><Plus size={15}/>New</button>
            ) : null}
            <button onClick={() => setMobileMenuOpen(v=>!v)} className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#D7E3EA] bg-white text-[#5B6D7E] hover:bg-[#F6FAFB]" aria-label="Menu"><Menu size={18} /></button>
          </div>
        </div>
        {mobileMenuOpen && (
          <div className="border-t border-[#D7E3EA] bg-white px-4 py-3 space-y-1">
            <button onClick={() => void startNewVisit()} className={`flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium ${page==='new'?'bg-[#E6F7FA] text-[#00556B]':'text-[#051933] hover:bg-[#F6FAFB]'}`}><FileText size={16}/>New Visit</button>
            <button onClick={() => void navTo('history')} className={`flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium ${page==='history'?'bg-[#E6F7FA] text-[#00556B]':'text-[#051933] hover:bg-[#F6FAFB]'}`}><History size={16}/>History</button>
            <button onClick={() => void navTo('settings')} className={`flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium ${page==='settings'?'bg-[#E6F7FA] text-[#00556B]':'text-[#051933] hover:bg-[#F6FAFB]'}`}><Settings2 size={16}/>Settings</button>
          </div>
        )}
      </header>

      <div className="xl:flex xl:min-h-screen">
        {/* Desktop sidebar */}
        <aside className="hidden xl:flex xl:w-[120px] xl:shrink-0 xl:flex-col xl:border-r xl:border-[#D7E3EA] xl:bg-white">
          <div className="px-4 py-5 border-b border-[#D7E3EA]">
            <img src="/icon.svg" alt="AUDORA logo" className="mx-auto h-11 w-11" />
            <div className="mt-2 text-center text-sm font-semibold tracking-[0.04em] text-[#051933]">AUDORA</div>
          </div>
          <nav className="flex-1 px-2 py-4 space-y-1">
            {[
              { id: 'new' as Page, label: 'New Visit', icon: <FileText size={18} /> },
              { id: 'history' as Page, label: 'History', icon: <History size={18} /> },
              { id: 'settings' as Page, label: 'Settings', icon: <Settings2 size={18} /> },
            ].map(item => (
              <button key={item.id} onClick={() => { if (item.id === 'new') void startNewVisit(); else void navTo(item.id); }}
                className={`flex w-full flex-col items-center gap-1.5 rounded-xl px-2 py-3 text-[11px] font-medium transition-colors ${page===item.id ? 'bg-[#E6F7FA] text-[#00556B] ring-1 ring-inset ring-[#A9DEE8]' : 'text-[#5B6D7E] hover:bg-[#F6FAFB] hover:text-[#051933]'}`}>
                {item.icon}<span>{item.label}</span>
              </button>
            ))}
          </nav>
        </aside>

        <div className="min-w-0 flex-1">
          {/* Desktop header */}
          <div className="hidden xl:block border-b border-[#D7E3EA] bg-white/90 backdrop-blur sticky top-0 z-30">
            <div className="mx-auto max-w-[1600px] px-8 py-4 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                {page === 'new' ? (
                  <>
                    <div>
                      <div className="flex items-center gap-3">
                        <h2 className="text-xl font-semibold tracking-tight text-[#051933]">New Visit</h2>
                        {draft && <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset ${statusTone(draft.status)}`}>{statusLabel(draft.status)}</span>}
                        {draft && <span className="text-xs text-[#5B6D7E]">{saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? 'All changes saved' : saveState === 'error' ? 'Save failed' : ''}</span>}
                      </div>
                      <p className="mt-0.5 text-sm text-[#5B6D7E]">Record the consult, review the SOAP note, then copy to AVImark.</p>
                    </div>
                  </>
                ) : page === 'history' ? (
                  <div><h2 className="text-xl font-semibold tracking-tight text-[#051933]">Visit history</h2><p className="mt-0.5 text-sm text-[#5B6D7E]">Reopen a visit to review audio, notes, SOAP, and transfer status.</p></div>
                ) : (
                  <div><h2 className="text-xl font-semibold tracking-tight text-[#051933]">Settings</h2><p className="mt-0.5 text-sm text-[#5B6D7E]">Configuration for this AUDORA instance.</p></div>
                )}
              </div>
              <div className="flex items-center gap-2">
                {page === 'new' && draft && (
                  <>
                    <button onClick={() => { void flushSave(); showNotice('ok','Saved.'); }} className="inline-flex items-center gap-2 rounded-lg border border-[#D7E3EA] bg-white px-3.5 py-2 text-sm font-medium text-[#051933] hover:bg-[#F6FAFB]"><Save size={15}/>Save</button>
                    <button onClick={() => void deleteVisit(draft.id)} className="inline-flex items-center gap-2 rounded-lg border border-[#F1CACA] bg-white px-3.5 py-2 text-sm font-medium text-[#DC4545] hover:bg-[#FFF7F7]"><Trash2 size={15}/>Delete</button>
                  </>
                )}
                {page === 'history' && <button onClick={() => void startNewVisit()} className="inline-flex items-center gap-2 rounded-lg bg-[#008DA6] px-3.5 py-2 text-sm font-semibold text-white hover:bg-[#00556B]"><Plus size={15}/>New visit</button>}
              </div>
            </div>
            {page === 'new' && draft && (
              <div className="mx-auto max-w-[1600px] px-8 pb-4">
                <div className="flex items-center gap-2">
                  <StepPill n={1} label="Record Visit" active={visitStep===1} done={visitStep>1} onClick={() => setVisitStep(1)} />
                  <div className="h-px w-8 bg-[#C9D9E3]" />
                  <StepPill n={2} label="Review SOAP" active={visitStep===2} done={false} onClick={() => setVisitStep(2)} />
                  <div className="h-px w-8 bg-[#C9D9E3]" />
                  <StepPill n={3} label="Copy to AVImark" active={false} done={copyStepReady && visitStep===2} onClick={() => { if (visitStep!==2) setVisitStep(2); }} />
                  <span className="ml-auto text-xs text-[#5B6D7E]">{visitStep===1 ? 'Record, add notes, then generate.' : 'Review, edit, copy, and confirm transfer.'}</span>
                </div>
              </div>
            )}
          </div>

          <main className="mx-auto max-w-[1600px] px-4 py-4 sm:px-6 xl:px-8 xl:py-6">
            {notice && (
              <div className={`mb-4 flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${notice.kind==='err' ? 'border-red-200 bg-red-50 text-red-800' : notice.kind==='warn' ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-[#A9DEE8] bg-[#E6F7FA] text-[#00556B]'}`}>
                {notice.kind === 'err' ? <AlertCircle size={16} className="mt-0.5 shrink-0" /> : <Check size={16} className="mt-0.5 shrink-0" />}
                <div className="flex-1">{notice.text}</div>
                <button onClick={() => setNotice(null)} className="text-current/70 hover:text-current" aria-label="Dismiss"><X size={16} /></button>
              </div>
            )}

            {busy && busy !== 'generate' && !busy.startsWith('regen-') && busy !== 'Saving recording…' && (
              <div className="mb-4 flex items-center gap-2 rounded-xl border border-[#CFE5EA] bg-[#F2FAFB] px-4 py-3 text-sm text-[#00556B]"><Loader2 size={16} className="animate-spin" />{busy}</div>
            )}

            {page === 'settings' && <SettingsPage config={config} />}

            {page === 'history' && (
              <HistoryPage visits={visits} loading={visitsLoading} onOpen={(id) => void openVisit(id)} onDelete={(id) => void deleteVisit(id)} onNew={() => void startNewVisit()} />
            )}

            {page === 'new' && !draft && (
              <div className={`${cardCls} mx-auto max-w-lg px-8 py-12 text-center`}>
                <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#E6F7FA] text-[#008DA6]"><AudioLines size={28} /></div>
                <h2 className="text-lg font-semibold text-[#051933]">Start a new visit</h2>
                <p className="mt-2 text-sm text-[#5B6D7E]">Record the consult, generate a structured SOAP note, and copy it into AVImark.</p>
                <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
                  <button onClick={() => void startNewVisit()} className="inline-flex items-center gap-2 rounded-lg bg-[#008DA6] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#00556B]"><Plus size={16} /> New visit</button>
                  <button onClick={() => void loadDemo()} className="inline-flex items-center gap-2 rounded-lg border border-[#D7E3EA] bg-white px-4 py-2.5 text-sm font-medium text-[#051933] hover:bg-[#F6FAFB]">Load demo</button>
                </div>
              </div>
            )}
            {page === 'new' && draft && (
              <div className="space-y-4">
                {visitStep === 1 ? (
                  <>
                    {/* Desktop workspace */}
                    <div className="hidden xl:grid xl:grid-cols-[minmax(0,0.95fr)_minmax(0,1.45fr)] xl:gap-5 items-start">
                      <div className="space-y-5">
                        <section className={cardCls}>
                          <div className="px-5 py-4 border-b border-[#E3EBEF]">
                            <h3 className="text-base font-semibold text-[#051933]">Patient &amp; Visit</h3>
                            <p className="mt-1 text-sm text-[#5B6D7E]">AVImark Patient ID is required before recording or generating SOAP.</p>
                          </div>
                          <div className="p-5 space-y-4">
                            <Field label="Patient ID / Reference *" required>
                              <input className={`${inputCls} ${!draft.meta.avimarkPatientId.trim() ? 'border-amber-300 bg-amber-50/40' : ''}`} value={draft.meta.avimarkPatientId} onChange={e => updateMeta({ avimarkPatientId: e.target.value })} placeholder="Enter AVImark Patient ID (required)" />
                            </Field>
                            {!draft.meta.avimarkPatientId.trim() && <p className="text-xs text-amber-700 -mt-2">Required for recording and SOAP generation.</p>}
                            <div className="grid grid-cols-2 gap-3">
                              <Field label="Patient name"><input className={inputCls} value={draft.meta.patientName} onChange={e => updateMeta({ patientName: e.target.value })} placeholder="Patient name" /></Field>
                              <Field label="Owner name"><input className={inputCls} value={draft.meta.ownerName} onChange={e => updateMeta({ ownerName: e.target.value })} placeholder="Client name" /></Field>
                            </div>
                            <Field label="Reason for visit"><input className={inputCls} value={draft.meta.reason} onChange={e => updateMeta({ reason: e.target.value })} placeholder="Chief concern / reason for visit" /></Field>
                            <div className="grid grid-cols-3 gap-3">
                              <Field label="Species"><select className={inputCls} value={draft.meta.species} onChange={e=>updateMeta({species:e.target.value})}>{SPECIES_OPTIONS.map(s=><option key={s} value={s}>{s}</option>)}</select></Field>
                              <Field label="Sex"><select className={inputCls} value={draft.meta.sex} onChange={e=>updateMeta({sex:e.target.value})}><option value="">—</option>{SEX_OPTIONS.map(s=><option key={s} value={s}>{s}</option>)}</select></Field>
                              <Field label="Visit date"><input type="date" className={inputCls} value={draft.meta.visitDate} onChange={e=>updateMeta({visitDate:e.target.value})} /></Field>
                            </div>
                            <details className="rounded-xl border border-[#E3EBEF] bg-[#F7FAFB] px-4 py-3">
                              <summary className="cursor-pointer text-sm font-medium text-[#5B6D7E] hover:text-[#051933]">More visit details</summary>
                              <div className="mt-3 grid grid-cols-2 gap-3">
                                <Field label="Breed"><input className={inputCls} value={draft.meta.breed} onChange={e=>updateMeta({breed:e.target.value})} placeholder="Breed" /></Field>
                                <Field label="Age"><input className={inputCls} value={draft.meta.age} onChange={e=>updateMeta({age:e.target.value})} placeholder="Age" /></Field>
                                <Field label="Weight"><input className={inputCls} value={draft.meta.weight} onChange={e=>updateMeta({weight:e.target.value})} placeholder="Weight" /></Field>
                                <Field label="Phone"><input className={inputCls} value={draft.meta.phone} onChange={e=>updateMeta({phone:e.target.value})} placeholder="Owner phone" /></Field>
                                <Field label="Visit type"><input className={inputCls} value={draft.meta.visitType} onChange={e=>updateMeta({visitType:e.target.value})} placeholder="Visit type" /></Field>
                                <Field label="Visit time"><input type="time" className={inputCls} value={draft.meta.visitTime} onChange={e=>updateMeta({visitTime:e.target.value})} /></Field>
                              </div>
                              <div className="mt-3">
                                <Field label="Presenting complaint"><textarea className={`${inputCls} min-h-[72px]`} value={draft.meta.presentingComplaint} onChange={e=>updateMeta({presentingComplaint:e.target.value})} placeholder="Presenting complaint details" /></Field>
                              </div>
                            </details>
                          </div>
                        </section>

                        <section className={cardCls}>
                          <button type="button" onClick={()=>setClinicalNotesOpen(v=>!v)} className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left">
                            <div>
                              <h3 className="text-base font-semibold text-[#051933]">Additional Clinical Notes</h3>
                              <p className="mt-1 text-sm text-[#5B6D7E]">Optional. Add vitals, exam findings, or context for SOAP generation.</p>
                            </div>
                            <span className="text-[#5B6D7E]">{clinicalNotesOpen ? <ChevronUp size={18}/> : <ChevronDown size={18}/>}</span>
                          </button>
                          {clinicalNotesOpen && (
                            <div className="px-5 pb-5">
                              <textarea className={`${inputCls} min-h-[180px] leading-relaxed`} value={(draft as any).notes || ''} onChange={e=>updateDraft({ notes: e.target.value } as any)} placeholder="Optional: vitals, exam findings, treatments given, client requests, reminders for the note..." />
                              <p className="mt-2 text-xs text-[#5B6D7E]">These notes are included in SOAP generation but are not the audio transcript.</p>
                            </div>
                          )}
                        </section>
                      </div>

                      <div className="space-y-5">
                        <section className={cardCls}>
                          <div className="px-5 py-4 border-b border-[#E3EBEF] flex items-start justify-between gap-4">
                            <div>
                              <h3 className="text-base font-semibold text-[#051933]">Consultation Recording</h3>
                              <p className="mt-1 text-sm text-[#5B6D7E]">Record the visit or upload an audio file. Transcript generation uses the saved recording.</p>
                            </div>
                            <div className="text-xs text-[#5B6D7E] text-right">
                              <div className="font-medium text-[#051933]">{draft.audioFile ? 'Audio attached' : 'No audio yet'}</div>
                              <div>{draft.audioDurationSec ? formatDuration(draft.audioDurationSec) : 'Ready when you are'}</div>
                            </div>
                          </div>
                          <div className="p-5">
                            <Recorder
                              existingAudioUrl={draft.audioFile ? api.audioUrl(draft.id) : null}
                              existingAudioName={draft.audioOriginalName}
                              existingDuration={draft.audioDurationSec}
                              onUpload={handleAudioUpload}
                              disabled={busy !== null}
                              canSave={hasPatientId}
                            />
                          </div>
                        </section>

                        <section className={cardCls}>
                          <div className="px-5 py-4 border-b border-[#E3EBEF] flex items-center justify-between gap-3 flex-wrap">
                            <div>
                              <div className="flex items-center gap-2">
                                <h3 className="text-base font-semibold text-[#051933]">Transcript</h3>
                                <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${draft.transcript?.trim() ? 'bg-[#E6F7FA] text-[#00556B] ring-[#A9DEE8]' : 'bg-slate-50 text-slate-600 ring-slate-200'}`}>{draft.transcript?.trim() ? 'Transcript ready' : 'Awaiting transcript'}</span>
                              </div>
                              <p className="mt-1 text-sm text-[#5B6D7E]">Transcribe your saved recording, review it, or type/paste manually before SOAP generation.</p>
                            </div>
                            <div className="flex items-center gap-2 flex-wrap">
                              {transcribeBtn}
                              <button type="button" onClick={()=>setManualTranscriptMode(v=>!v)} className="inline-flex items-center gap-2 rounded-lg border border-[#D7E3EA] bg-white px-3 py-2 text-sm font-medium text-[#051933] hover:bg-[#F6FAFB]">{manualTranscriptMode ? 'Hide editor' : (draft.transcript?.trim() ? 'Edit transcript' : 'Manual entry')}</button>
                            </div>
                          </div>
                          <div className="p-5 space-y-3">
                            {manualTranscriptMode ? (
                              <textarea className={`${inputCls} min-h-[220px] leading-relaxed`} value={draft.transcript} onChange={e=>updateDraft({ transcript: e.target.value })} placeholder="Paste or type the consultation transcript here..." />
                            ) : (
                              <div className="rounded-xl border border-[#E3EBEF] bg-[#F7FAFB] px-4 py-3 min-h-[140px]">
                                {draft.transcript?.trim() ? (
                                  <p className="text-sm leading-relaxed text-[#243B53] whitespace-pre-wrap">{draft.transcript}</p>
                                ) : (
                                  <p className="text-sm text-[#5B6D7E]">No transcript yet. Transcribe your saved recording, generate SOAP, or use manual entry.</p>
                                )}
                              </div>
                            )}
                            {genErrorBanner}
                          </div>
                        </section>

                        <div className="flex items-center justify-between gap-3 pt-1">
                          <p className="text-sm text-[#5B6D7E]">{!hasPatientId ? 'Enter Patient ID to enable generation.' : !hasSource ? 'Add a recording, transcript, or clinical notes to generate SOAP.' : 'Ready to generate your SOAP note.'}</p>
                          <button onClick={() => void handleGenerate()} disabled={!!busy || !canGenerate} className="inline-flex items-center gap-2 rounded-lg bg-[#008DA6] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#00556B] disabled:cursor-not-allowed disabled:opacity-50">
                            {busy === 'generate' ? <Loader2 size={16} className="animate-spin" /> : <Wand2 size={16} />} Generate SOAP
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Mobile layout */}
                    <div className="xl:hidden space-y-4">
                      <section className={cardCls}>
                        <div className="p-4 space-y-3">
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <h3 className="text-sm font-semibold text-[#051933]">Patient ID / Reference <span className="text-[#DC4545]">*</span></h3>
                              <p className="mt-0.5 text-xs text-[#5B6D7E]">Required before recording or generating SOAP.</p>
                            </div>
                          </div>
                          <input className={`${inputCls} ${!draft.meta.avimarkPatientId.trim() ? 'border-amber-300 bg-amber-50/40' : ''}`} value={draft.meta.avimarkPatientId} onChange={e => updateMeta({ avimarkPatientId: e.target.value })} placeholder="Enter AVImark Patient ID" />
                          <button type="button" onClick={()=>setPatientDetailsOpen(v=>!v)} className="inline-flex items-center gap-1.5 text-sm font-medium text-[#008DA6]">
                            {patientDetailsOpen ? <ChevronUp size={15}/> : <ChevronDown size={15}/>} {patientDetailsOpen ? 'Hide patient details' : 'Add patient details (optional)'}
                          </button>
                          {patientDetailsOpen && (
                            <div className="grid grid-cols-1 gap-3 pt-1">
                              <Field label="Patient name"><input className={inputCls} value={draft.meta.patientName} onChange={e => updateMeta({ patientName: e.target.value })} placeholder="Patient name" /></Field>
                              <Field label="Owner name"><input className={inputCls} value={draft.meta.ownerName} onChange={e => updateMeta({ ownerName: e.target.value })} placeholder="Client name" /></Field>
                              <Field label="Reason for visit"><input className={inputCls} value={draft.meta.reason} onChange={e => updateMeta({ reason: e.target.value })} placeholder="Chief concern" /></Field>
                            </div>
                          )}
                        </div>
                      </section>

                      <section className={`${cardCls} p-4`}>
                        <div className="text-center mb-4">
                          <h3 className="text-base font-semibold text-[#051933]">Consultation Recording</h3>
                          <p className="mt-1 text-sm text-[#5B6D7E]">Capture the visit audio. You can also upload a file.</p>
                        </div>
                        <Recorder
                          existingAudioUrl={draft.audioFile ? api.audioUrl(draft.id) : null}
                          existingAudioName={draft.audioOriginalName}
                          existingDuration={draft.audioDurationSec}
                          onUpload={handleAudioUpload}
                          disabled={busy !== null}
                          canSave={hasPatientId}
                          prominent
                        />
                      </section>

                      <section className={cardCls}>
                        <button type="button" onClick={()=>setClinicalNotesOpen(v=>!v)} className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left">
                          <div>
                            <h3 className="text-sm font-semibold text-[#051933]">Clinical Notes</h3>
                            <p className="mt-0.5 text-xs text-[#5B6D7E]">Optional context for SOAP generation</p>
                          </div>
                          <span className="text-[#5B6D7E]">{clinicalNotesOpen ? <ChevronUp size={18}/> : <ChevronDown size={18}/>}</span>
                        </button>
                        {clinicalNotesOpen && (
                          <div className="px-4 pb-4">
                            <textarea className={`${inputCls} min-h-[120px] leading-relaxed`} value={(draft as any).notes || ''} onChange={e=>updateDraft({ notes: e.target.value } as any)} placeholder="Optional vitals, exam findings, medications given..." />
                          </div>
                        )}
                      </section>

                      <section className={cardCls}>
                        <div className="px-4 py-3.5 border-b border-[#E3EBEF] flex items-center justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <h3 className="text-sm font-semibold text-[#051933]">Transcript</h3>
                              <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${draft.transcript?.trim() ? 'bg-[#E6F7FA] text-[#00556B] ring-[#A9DEE8]' : 'bg-slate-50 text-slate-600 ring-slate-200'}`}>{draft.transcript?.trim() ? 'Ready' : 'None'}</span>
                            </div>
                            <p className="mt-0.5 text-xs text-[#5B6D7E]">Preview or expand to review/edit.</p>
                          </div>
                          <div className="flex items-center gap-3">
                            {transcribeBtn}
                            <button type="button" onClick={()=>{ setTranscriptExpanded(v=>!v); if(!transcriptExpanded) setManualTranscriptMode(true); }} className="text-sm font-medium text-[#008DA6]">{transcriptExpanded ? 'Collapse' : 'Expand'}</button>
                          </div>
                        </div>
                        <div className="p-4 space-y-3">
                          {!transcriptExpanded ? (
                            <div className="text-sm text-[#5B6D7E] leading-relaxed">
                              {draft.transcript?.trim() ? <p className="line-clamp-3 whitespace-pre-wrap">{draft.transcript}</p> : <p>No transcript yet. Transcribe your saved recording, or enter manually.</p>}
                            </div>
                          ) : (
                            <div className="space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs text-[#5B6D7E]">Manual transcript entry / review</span>
                                <button type="button" onClick={()=>setManualTranscriptMode(v=>!v)} className="text-xs font-medium text-[#008DA6]">{manualTranscriptMode ? 'Preview' : 'Edit'}</button>
                              </div>
                              {manualTranscriptMode ? (
                                <textarea className={`${inputCls} min-h-[180px] leading-relaxed`} value={draft.transcript} onChange={e=>updateDraft({ transcript: e.target.value })} placeholder="Paste or type transcript..." />
                              ) : (
                                <div className="rounded-xl border border-[#E3EBEF] bg-[#F7FAFB] px-3 py-3 text-sm text-[#243B53] whitespace-pre-wrap min-h-[100px]">{draft.transcript?.trim() || 'No transcript yet.'}</div>
                              )}
                            </div>
                          )}
                          {genErrorBanner}
                        </div>
                      </section>

                      <div className="sticky bottom-3 z-10 pt-1">
                        <div className={`${cardCls} p-3 flex items-center gap-3`}>
                          <div className="min-w-0 flex-1">
                            <div className="text-xs text-[#5B6D7E] truncate">{!hasPatientId ? 'Patient ID required' : !hasSource ? 'Add recording, transcript, or notes' : 'Ready to generate'}</div>
                          </div>
                          <button onClick={() => void handleGenerate()} disabled={!!busy || !canGenerate} className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#008DA6] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#00556B] disabled:cursor-not-allowed disabled:opacity-50 min-w-[150px]">
                            {busy === 'generate' ? <Loader2 size={16} className="animate-spin" /> : <Wand2 size={16} />} Generate SOAP
                          </button>
                        </div>
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    {/* Review SOAP step */}
                    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.5fr)] gap-5 items-start">
                      <div className="space-y-5">
                        <section className={cardCls}>
                          <div className="px-5 py-4 border-b border-[#E3EBEF] flex items-center justify-between gap-3">
                            <div>
                              <h3 className="text-base font-semibold text-[#051933]">Patient summary</h3>
                              <p className="mt-1 text-sm text-[#5B6D7E]">Reference details for this visit.</p>
                            </div>
                            <button onClick={() => setVisitStep(1)} className="text-sm font-medium text-[#008DA6] hover:text-[#00556B]">Edit visit</button>
                          </div>
                          <div className="p-5 space-y-3 text-sm">
                            <SummaryRow label="Patient ID" value={draft.meta.avimarkPatientId || '—'} />
                            <SummaryRow label="Patient" value={draft.meta.patientName || '—'} />
                            <SummaryRow label="Owner" value={draft.meta.ownerName || '—'} />
                            <SummaryRow label="Reason" value={draft.meta.reason || '—'} />
                            <SummaryRow label="Visit date" value={draft.meta.visitDate ? formatDateOnly(draft.meta.visitDate) : '—'} />
                            <div className="pt-2 flex flex-wrap gap-2">
                              <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset ${statusTone(draft.status)}`}>{statusLabel(draft.status)}</span>
                              <span className="inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-medium bg-[#F6FAFB] text-[#5B6D7E] ring-1 ring-inset ring-[#D7E3EA]">{draft.audioFile ? `Audio ${draft.audioDurationSec ? formatDuration(draft.audioDurationSec) : 'attached'}` : 'No audio'}</span>
                            </div>
                          </div>
                        </section>

                        <section className={cardCls}>
                          <div className="px-5 py-4 border-b border-[#E3EBEF]">
                            <h3 className="text-base font-semibold text-[#051933]">Consultation audio</h3>
                            <p className="mt-1 text-sm text-[#5B6D7E]">Original recording for reference.</p>
                          </div>
                          <div className="p-5">
                            {draft.audioFile ? (
                              <div className="space-y-2">
                                <audio controls preload="metadata" src={api.audioUrl(draft.id)} className="w-full" />
                                <div className="text-xs text-[#5B6D7E] flex flex-wrap gap-x-3 gap-y-1">
                                  <span>{draft.audioOriginalName || 'Recording'}</span>
                                  {draft.audioDurationSec ? <span>{formatDuration(draft.audioDurationSec)}</span> : null}
                                </div>
                              </div>
                            ) : (
                              <div className="rounded-xl border border-dashed border-[#D7E3EA] bg-[#F7FAFB] px-4 py-6 text-sm text-[#5B6D7E] text-center">No audio attached to this visit.</div>
                            )}
                          </div>
                        </section>

                        <section className={cardCls}>
                          <div className="px-5 py-4 border-b border-[#E3EBEF]">
                            <h3 className="text-base font-semibold text-[#051933]">Original transcript</h3>
                            <p className="mt-1 text-sm text-[#5B6D7E]">Source transcript used for generation.</p>
                          </div>
                          <div className="p-5">
                            <div className="rounded-xl border border-[#E3EBEF] bg-[#F7FAFB] px-4 py-3 max-h-[280px] overflow-auto">
                              <p className="text-sm leading-relaxed text-[#243B53] whitespace-pre-wrap">{draft.transcript?.trim() || 'No transcript available.'}</p>
                            </div>
                          </div>
                        </section>

                        <section className={cardCls}>
                          <div className="px-5 py-4 border-b border-[#E3EBEF]">
                            <h3 className="text-base font-semibold text-[#051933]">Additional clinical notes</h3>
                            <p className="mt-1 text-sm text-[#5B6D7E]">Context provided before generation.</p>
                          </div>
                          <div className="p-5">
                            <div className="rounded-xl border border-[#E3EBEF] bg-[#F7FAFB] px-4 py-3 max-h-[220px] overflow-auto">
                              <p className="text-sm leading-relaxed text-[#243B53] whitespace-pre-wrap">{(draft.notes || '').trim() || 'No additional clinical notes.'}</p>
                            </div>
                          </div>
                        </section>
                      </div>

                      <div className="space-y-4">
                        <SoapTab
                          draft={draft}
                          onSubjective={(patch) => updateSoap({ ...draft.soap, subjective: { ...draft.soap.subjective, ...patch } })}
                          onObjective={(patch) => updateSoap({ ...draft.soap, objective: { ...draft.soap.objective, ...patch } })}
                          onAssessment={(index, patch) => { const arr = draft.soap.assessment.map((a,i)=> i===index?{...a,...patch}:a); updateSoap({ ...draft.soap, assessment: arr }); }}
                          addAssessment={() => updateSoap({ ...draft.soap, assessment: [...draft.soap.assessment, { problem:'', differentials:'', rationale:'' }] })}
                          removeAssessment={(index) => { const arr = draft.soap.assessment.filter((_,i)=>i!==index); updateSoap({ ...draft.soap, assessment: arr.length?arr:[{ problem:'', differentials:'', rationale:'' }] }); }}
                          onPlan={(index, patch) => { const arr = draft.soap.plan.map((p,i)=> i===index?{...p,...patch}:p); updateSoap({ ...draft.soap, plan: arr }); }}
                          addPlan={() => updateSoap({ ...draft.soap, plan: [...draft.soap.plan, { problem:'', diagnostics:'', treatments:'', medications:'', clientEducation:'', followUp:'' }] })}
                          removePlan={(index) => { const arr = draft.soap.plan.filter((_,i)=>i!==index); updateSoap({ ...draft.soap, plan: arr.length?arr:[{ problem:'', diagnostics:'', treatments:'', medications:'', clientEducation:'', followUp:'' }] }); }}
                          onSoap={(patch) => updateSoap({ ...draft.soap, ...patch })}
                          onGenerate={handleGenerate}
                          onRegenerateSection={handleRegenerateSection}
                          onCopy={handleCopy}
                          onToggleTransfer={(section, value) => { const t = { ...draft.transfer, [section]: value }; updateTransfer(t); if (draft.status !== 'completed') { const all = t.subjective && t.objective && t.assessment && t.plan; scheduleSave({ status: all ? 'entered' : (draft.status === 'entered' ? 'soap_ready' : draft.status) }); } }}
                          onMarkCompleted={markCompleted}
                          busy={busy}
                        />
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
function StepPill({ n, label, active, done, onClick }: { n: number; label: string; active: boolean; done: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${active ? 'bg-[#008DA6] text-white shadow-sm' : done ? 'bg-[#E6F7FA] text-[#00556B] ring-1 ring-inset ring-[#A9DEE8]' : 'bg-[#F6FAFB] text-[#5B6D7E] hover:bg-[#EDF4F7] ring-1 ring-inset ring-[#D7E3EA]'}`}>
      <span className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${active ? 'bg-white/20 text-white' : done ? 'bg-[#008DA6] text-white' : 'bg-white text-[#5B6D7E] ring-1 ring-inset ring-[#D7E3EA]'}`}>{done && !active ? <Check size={12}/> : n}</span>
      {label}
    </button>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2 border-b border-[#F0F4F8] last:border-0 last:pb-0">
      <span className="text-[#5B6D7E] shrink-0">{label}</span>
      <span className="text-[#051933] font-medium text-right break-words">{value}</span>
    </div>
  );
}

const SPECIES_OPTIONS = ['Canine', 'Feline', 'Rabbit', 'Guinea pig', 'Ferret', 'Avian', 'Reptile', 'Other'] as const;
const SEX_OPTIONS = ['M', 'MN', 'F', 'FS', 'Unknown'] as const;

function hasAnySoapContent(soap: SoapNote): boolean {
  const s = soap;
  const strings = [s.subjective.chiefComplaint, s.subjective.history, s.subjective.medications, s.subjective.allergies, s.subjective.diet, s.subjective.environment, s.objective.attitude, s.objective.temperature, s.objective.heartRate, s.objective.respiratoryRate, s.objective.weight, s.objective.bcs, s.objective.mmCrt, s.objective.hydration, s.objective.painScore, s.objective.physicalExam, s.objective.diagnostics, s.clientCommunication, s.followUpSummary];
  if (strings.some(x => x && x.trim())) return true;
  if (s.assessment.some(a => a.problem || a.differentials || a.rationale)) return true;
  if (s.plan.some(p => p.problem || p.diagnostics || p.treatments || p.medications || p.clientEducation || p.followUp)) return true;
  return false;
}

function sectionLabel(s: SoapSectionKey): string {
  return ({ subjective: 'Subjective', objective: 'Objective', assessment: 'Assessment', plan: 'Plan' } as any)[s] || s;
}

function validatePatientId(patientId: string): string | null {
  return patientId.trim()
    ? null
    : 'Enter the AVImark Patient ID before recording, uploading audio, or generating a SOAP note.';
}

function SettingsPage({ config }: { config: ConfigResponse | null }) {
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className={`${cardCls} p-5`}>
        <h2 className="text-lg font-semibold text-[#051933]">Settings</h2>
        <p className="mt-1 text-sm text-[#5B6D7E]">Configuration for this AUDORA instance.</p>
        <dl className="mt-5 divide-y divide-[#E3EBEF] text-sm">
          <div className="flex items-center justify-between gap-4 py-3"><dt className="text-[#5B6D7E]">Clinic</dt><dd className="font-medium text-[#051933]">{config?.clinicName || 'Taylor Veterinary Clinic'}</dd></div>
          <div className="flex items-center justify-between gap-4 py-3"><dt className="text-[#5B6D7E]">Gemini API key</dt><dd className={config?.hasGeminiKey ? 'font-medium text-[#00556B]' : 'font-medium text-amber-700'}>{config?.hasGeminiKey ? 'Configured' : 'Not configured (demo fallback)'}</dd></div>
          <div className="flex items-center justify-between gap-4 py-3"><dt className="text-[#5B6D7E]">Gemini model</dt><dd className="font-medium text-[#051933]">{config?.defaultModel || 'gemini-3.5-flash-lite'}</dd></div>
        </dl>
        <p className="mt-4 text-xs text-[#5B6D7E]">Set <code className="rounded bg-slate-100 px-1">GEMINI_API_KEY</code> in the server environment. Optional: <code className="rounded bg-slate-100 px-1">GEMINI_MODEL</code>.</p>
      </div>
      <div className={`${cardCls} p-5`}>
        <h3 className="text-sm font-semibold text-[#051933]">Workflow</h3>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-[#5B6D7E]">
          <li>Create a visit and enter the AVImark Patient ID.</li>
          <li>Record the consultation (or upload audio) and add any notes.</li>
          <li>Generate the SOAP note, review/edit each section.</li>
          <li>Copy each section into AVImark, then mark it transferred.</li>
          <li>When all four sections are transferred, mark the visit completed.</li>
        </ol>
      </div>
    </div>
  );
}

function HistoryPage({ visits, loading, onOpen, onDelete, onNew }: { visits: Visit[]; loading: boolean; onOpen: (id: string) => void; onDelete: (id: string) => void; onNew: () => void; }) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 xl:hidden">
        <div>
          <h2 className="text-lg font-semibold text-[#051933]">Visit history</h2>
          <p className="text-sm text-[#5B6D7E]">Reopen or delete visits.</p>
        </div>
        <button onClick={onNew} className="inline-flex items-center gap-2 rounded-lg bg-[#008DA6] px-3 py-2 text-sm font-semibold text-white hover:bg-[#00556B]"><Plus size={15} /> New</button>
      </div>
      <div className={cardCls}>
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-[#5B6D7E]"><Loader2 size={16} className="animate-spin" /> Loading…</div>
        ) : visits.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-[#5B6D7E]">No visits yet.</div>
        ) : (
          <ul className="divide-y divide-[#E3EBEF]">
            {visits.map((v) => (
              <li key={v.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[#051933]">{v.meta.patientName || 'Unnamed patient'}</span>
                    <span className="rounded bg-[#F6FAFB] px-1.5 py-0.5 text-[11px] font-medium text-[#5B6D7E] ring-1 ring-inset ring-[#D7E3EA]">ID: {v.meta.avimarkPatientId || '—'}</span>
                    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${statusTone(v.status)}`}>{statusLabel(v.status)}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-[#5B6D7E]">
                    <span>{formatDateTime(v.createdAt)}</span>
                    <span>Recording: {v.audioDurationSec ? formatDuration(v.audioDurationSec) : (v.audioFile ? 'attached' : 'none')}</span>
                    <span>Transferred: {(['subjective','objective','assessment','plan'] as const).filter(k=>v.transfer?.[k]).length}/4</span>
                    {v.meta.reason ? <span className="truncate">{v.meta.reason}</span> : null}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => onOpen(v.id)} className="inline-flex items-center gap-1.5 rounded-lg border border-[#D7E3EA] bg-white px-3 py-2 text-sm font-medium text-[#051933] hover:bg-[#F6FAFB]"><FolderOpen size={15} /> Open</button>
                  <button onClick={() => onDelete(v.id)} className="inline-flex items-center gap-1.5 rounded-lg border border-[#F1CACA] bg-white px-3 py-2 text-sm font-medium text-[#DC4545] hover:bg-[#FFF7F7]"><Trash2 size={15} /></button>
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
  prominent?: boolean;
}) {
  const { existingAudioUrl, existingAudioName, existingDuration, onUpload, disabled, canSave, prominent } = props;
  const [state, setState] = useState<'idle' | 'recording' | 'paused' | 'recorded' | 'saving'>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [permError, setPermError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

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
    setState('saving'); setSavedMsg(null); setUploadError(null);
    try {
      await onUpload(b, duration);
      setSavedMsg('Recording saved to this visit.');
      setState('idle');
      if (previewUrl) { URL.revokeObjectURL(previewUrl); }
      setPreviewUrl(null); setBlob(null); setElapsed(0); accumulatedRef.current = 0; chunksRef.current = [];
    } catch (e: any) {
      setUploadError(e?.message || 'Upload failed. Check your connection and try again.');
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

  const statusText = state === 'recording' ? 'Recording' : state === 'paused' ? 'Paused' : state === 'saving' ? 'Saving' : state === 'recorded' ? (uploadError ? 'Not saved' : 'Processing') : 'Ready';
  const statusColor = state === 'recording' ? 'text-[#DC4545]' : state === 'paused' ? 'text-amber-700' : state === 'saving' ? 'text-[#008DA6]' : 'text-[#5B6D7E]';
  const micSize = prominent ? 'h-[132px] w-[132px]' : 'h-[96px] w-[96px]';
  const micIcon = prominent ? 44 : 34;

  return (
    <div className="space-y-4">
      {permError && <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">{permError}</div>}
      {savedMsg && <div className="rounded-lg border border-[#A9DEE8] bg-[#E6F7FA] px-3 py-2.5 text-sm text-[#00556B]">{savedMsg}</div>}
      {!canRecord && state === 'idle' && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
          <div className="font-semibold">Live mic recording is unavailable on this connection.</div>
          <div className="mt-1 leading-relaxed">{!isSecure ? 'Microphone requires HTTPS or localhost. Use "Upload Audio File" below, or open on the clinic PC (localhost).' : 'This browser does not support MediaRecorder. Use "Upload Audio File" below.'}</div>
        </div>
      )}

      <div className={`rounded-2xl border border-[#DCE8EE] bg-[#F7FAFB] px-4 ${prominent ? 'py-7' : 'py-5'}`}>
        <div className="flex flex-col items-center text-center">
          <div className="mb-4 flex items-end gap-1.5 h-10" aria-hidden="true">
            {Array.from({ length: 18 }).map((_, i) => {
              const active = state === 'recording';
              const h = active ? Math.max(0.2, Math.min(1, (Math.sin((i / 18) * Math.PI) * 0.55) + (level * (0.45 + (i % 3) * 0.15)))) : (state === 'paused' ? 0.25 : 0.18 + (i % 4) * 0.04);
              return <span key={i} className={`w-1.5 rounded-full ${active ? 'bg-[#00E5FF]' : state === 'paused' ? 'bg-amber-300' : 'bg-[#BEEBF2]'}`} style={{ height: `${Math.round(h * 40)}px`, transition: 'height 120ms linear', animation: active ? `wave 0.9s ${i * 0.03}s ease-in-out infinite` : undefined }} />;
            })}
          </div>

          {state === 'idle' || state === 'recorded' || state === 'saving' ? (
            <button onClick={startRecording} disabled={disabled || !canRecord || state === 'saving' || !canSave}
              className={`relative inline-flex ${micSize} shrink-0 items-center justify-center rounded-full brand-gradient text-white shadow-[0_8px_24px_rgba(0,141,166,0.30)] hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 ${canSave && canRecord && !disabled ? 'ring-8 ring-[#D6F3F7]' : ''}`}
              title={!canSave ? 'Enter the AVImark Patient ID first' : canRecord ? 'Start recording' : 'Microphone unavailable'} aria-label="Start recording">
              {state === 'saving' ? <Loader2 size={micIcon} className="animate-spin" /> : <Mic size={micIcon} />}
            </button>
          ) : (
            <div className="flex items-center gap-4">
              <button onClick={state === 'recording' ? pauseRecording : resumeRecording} className="inline-flex h-14 w-14 items-center justify-center rounded-full border border-[#D7E3EA] bg-white text-[#051933] shadow-sm hover:bg-[#F6FAFB]" title={state === 'recording' ? 'Pause' : 'Resume'} aria-label={state === 'recording' ? 'Pause recording' : 'Resume recording'}>
                {state === 'recording' ? <Pause size={22} /> : <Play size={22} className="ml-0.5" />}
              </button>
              <button onClick={stopRecording} className={`relative inline-flex ${micSize} items-center justify-center rounded-full bg-[#DC4545] text-white shadow-[0_8px_24px_rgba(220,69,69,0.22)] hover:bg-[#C93F3F]`} title="Stop and save recording" aria-label="Stop recording">
                {state === 'recording' && <span className="record-pulse absolute inset-0 rounded-full" />}
                <Square size={prominent ? 36 : 28} className="relative" />
              </button>
              <button onClick={discardRecording} className="inline-flex h-14 w-14 items-center justify-center rounded-full border border-[#F1CACA] bg-white text-[#DC4545] shadow-sm hover:bg-[#FFF7F7]" title="Discard recording" aria-label="Discard recording">
                <Trash2 size={20} />
              </button>
            </div>
          )}

          <div className="mt-5">
            <div className={`text-3xl font-semibold tabular-nums tracking-tight ${state === 'recording' ? 'text-[#051933]' : 'text-[#243B53]'}`}>{formatDuration(elapsed) || '0:00'}</div>
            <div className={`mt-1 text-sm font-medium ${statusColor}`}>{statusText}{state === 'recording' && <span className="ml-1 inline-block h-2 w-2 rounded-full bg-[#DC4545] animate-pulse align-middle" />}</div>
            <p className="mt-2 text-xs text-[#5B6D7E] max-w-[320px]">{!canSave ? 'Enter the AVImark Patient ID to enable recording.' : state === 'recording' ? 'Recording in progress. Pause or stop when finished.' : state === 'paused' ? 'Recording paused. Resume or stop to save.' : state === 'saving' ? 'Uploading and attaching audio to this visit.' : 'Tap the microphone to start recording this visit.'}</p>
          </div>
        </div>
      </div>

      <div className="flex flex-col items-center gap-3">
        <label className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-medium ${(disabled || state==='saving' || state==='recording' || state==='paused' || !canSave) ? 'pointer-events-none border-[#D7E3EA] bg-white text-[#7A8C9D] opacity-60' : 'border-[#A9DEE8] bg-white text-[#00556B] hover:bg-[#F2FAFB]'}`}>
          <Upload size={16} /> Upload Audio File
          <input type="file" accept="audio/*,.webm,.m4a,.mp3,.wav,.ogg,.mp4" className="hidden" disabled={disabled || state==='saving' || state==='recording' || state==='paused' || !canSave} onChange={(e) => { const f = e.target.files?.[0] || null; void handleFilePick(f); e.currentTarget.value = ''; }} />
        </label>
        <div className="text-xs text-[#5B6D7E]">Supported: webm, m4a, mp3, wav, ogg, mp4</div>
      </div>

      <div className="rounded-xl border border-[#E3EBEF] bg-white px-4 py-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-medium text-[#5B6D7E]">Current visit audio</div>
            <div className="mt-0.5 text-sm text-[#051933] truncate">{existingAudioName || (existingAudioUrl ? 'Recording attached' : 'No recording attached yet')}</div>
          </div>
          {existingDuration ? <div className="text-xs text-[#5B6D7E] tabular-nums">{formatDuration(existingDuration)}</div> : null}
        </div>
        {existingAudioUrl && (
          <audio controls preload="metadata" src={existingAudioUrl} className="mt-3 w-full" />
        )}
      </div>

      {(state === 'recorded' && blob && previewUrl) && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div>Recording ready but not saved. Retry upload.</div>
            {uploadError && <div className="mt-0.5 text-xs text-amber-800 break-words">{uploadError}</div>}
          </div>
          <button onClick={() => void doUpload(blob, accumulatedRef.current || null)} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-amber-700">Retry</button>
        </div>
      )}
    </div>
  );
}





