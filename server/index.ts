import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createVisit, deleteVisit, getUploadsDir, getVisit, listVisits, updateVisit } from './storage.js';
import { repairAudioFileOnDisk } from './audio.js';
import { generateSoapWithGemini, getGeminiConfig, transcribeAudioWithGemini } from './gemini.js';
import { EMPTY_SOAP, emptyMeta, emptyTransfer, type Visit, type VisitMeta, type SoapNote, type SoapSectionKey } from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');
const PORT = Number(process.env.PORT || 3001);

const app = express();
app.use(express.json({ limit: '2mb' }));

// ---------- uploads ----------
const uploadsDir = getUploadsDir();
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadsDir),
  filename: (_req, file, cb) => {
    const safeBase = (file.originalname || 'recording')
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 80) || 'recording';
    const ext = path.extname(safeBase) || mimeToExt(file.mimetype) || '.webm';
    const name = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`;
    cb(null, name);
  },
});
const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 }, // 25MB
  fileFilter: (_req, file, cb) => {
    // accept audio; some browsers label webm as video/webm
    const ok = (file.mimetype || '').startsWith('audio/') || (file.mimetype || '').startsWith('video/webm') || (file.mimetype || '') === 'application/octet-stream';
    if (ok) cb(null, true);
    else cb(new Error(`Unsupported file type: ${file.mimetype}`));
  },
});

function mimeToExt(mime: string): string {
  const m = (mime || '').toLowerCase();
  if (m.includes('webm')) return '.webm';
  if (m.includes('mp4') || m.includes('m4a')) return '.m4a';
  if (m.includes('mpeg') || m.includes('mp3')) return '.mp3';
  if (m.includes('wav')) return '.wav';
  if (m.includes('ogg')) return '.ogg';
  return '.webm';
}

// ---------- helpers ----------
function asyncHandler(fn: (req: express.Request, res: express.Response) => Promise<any>) {
  return (req: express.Request, res: express.Response) => {
    void fn(req, res).catch((err) => {
      console.error(err);
      const status = (err as any)?.status && Number.isInteger((err as any).status) ? (err as any).status : 500;
      res.status(status).json({ error: err?.message || 'Internal server error' });
    });
  };
}

function paramId(req: express.Request): string {
  const v = (req.params as any).id;
  return Array.isArray(v) ? String(v[0] ?? '') : String(v ?? '');
}

function parseMeta(body: any): Partial<VisitMeta> {
  const src = body?.meta && typeof body.meta === 'object' ? body.meta : body;
  const out: any = {};
  const fields = ['avimarkPatientId','patientName','species','breed','sex','age','weight','ownerName','phone','visitDate','visitTime','visitType','reason','presentingComplaint'];
  for (const f of fields) {
    if (typeof src?.[f] === 'string') out[f] = src[f];
  }
  return out;
}

function normalizeIncomingSoap(soap: any): SoapNote {
  // accept full soap object from client; fall back to empty
  if (!soap || typeof soap !== 'object') return structuredClone(EMPTY_SOAP);
  const base = structuredClone(EMPTY_SOAP);
  const subj = soap.subjective || {};
  const obj = soap.objective || {};
  base.subjective = {
    chiefComplaint: s(subj.chiefComplaint),
    history: s(subj.history),
    medications: s(subj.medications),
    allergies: s(subj.allergies),
    diet: s(subj.diet),
    environment: s(subj.environment),
  };
  base.objective = {
    attitude: s(obj.attitude),
    temperature: s(obj.temperature),
    heartRate: s(obj.heartRate),
    respiratoryRate: s(obj.respiratoryRate),
    weight: s(obj.weight),
    bcs: s(obj.bcs),
    mmCrt: s(obj.mmCrt),
    hydration: s(obj.hydration),
    painScore: s(obj.painScore),
    physicalExam: s(obj.physicalExam),
    diagnostics: s(obj.diagnostics),
  };
  base.assessment = Array.isArray(soap.assessment) && soap.assessment.length
    ? soap.assessment.map((a: any) => ({ problem: s(a?.problem), differentials: s(a?.differentials), rationale: s(a?.rationale) }))
    : base.assessment;
  base.plan = Array.isArray(soap.plan) && soap.plan.length
    ? soap.plan.map((p: any) => ({ problem: s(p?.problem), diagnostics: s(p?.diagnostics), treatments: s(p?.treatments), medications: s(p?.medications), clientEducation: s(p?.clientEducation), followUp: s(p?.followUp) }))
    : base.plan;
  base.clientCommunication = s(soap.clientCommunication);
  base.followUpSummary = s(soap.followUpSummary);
  return base;
}
function s(v: any): string { return typeof v === 'string' ? v : (v == null ? '' : String(v)); }

// ---------- config ----------
app.get('/api/config', (_req, res) => {
  res.json(getGeminiConfig());
});

// ---------- demo visit (sample recording + transcript for easy demo) ----------
app.post('/api/demo', asyncHandler(async (_req, res) => {
  const demoMeta: VisitMeta = {
    ...emptyMeta(),
    avimarkPatientId: 'DEMO-1001',
    patientName: 'Bella',
    species: 'Canine',
    breed: 'Labrador Retriever',
    sex: 'FS',
    age: '4 yr',
    weight: '27.3 kg',
    ownerName: 'Sarah Johnson',
    phone: '(555) 014-2388',
    visitType: 'Sick visit',
    reason: 'Vomiting',
    presentingComplaint: 'Started yesterday, ~3 episodes (food/bile). Still drinking, appetite decreased. No diarrhea, no known toxin exposure.',
  };
  const demoTranscript = `Dr: Hi, this is Dr. Smith. Today we're seeing Bella, a 4-year-old spayed female Labrador Retriever. Owner is Sarah Johnson. Reason for visit is vomiting.
Owner: She started vomiting yesterday, about three episodes, mostly food and some bile. She is still drinking water. No diarrhea. Appetite is decreased today. No known toxin exposure. She is indoor/outdoor and lives with one other dog.
Dr: Current medications?
Owner: Heartgard monthly, no other medications. No known allergies. Diet is Purina Pro Plan adult.
Dr: On exam Bella is bright, alert, and responsive. Temperature 101.8 F. Heart rate 110 bpm. Respiratory rate 24 brpm. Weight 27.3 kg. Body condition score 6/9. Mucous membranes pink and moist, CRT < 2 seconds. Hydration adequate.
Dr: Physical exam: ears and eyes clear, no nasal discharge. Mouth has mild tartar. Heart and lungs normal, no murmur, lungs clear. Abdomen mildly tense on cranial palpation but no mass palpated. No peripheral lymph node enlargement. Skin and coat normal. Ambulatory, no lameness. Neurologically appropriate.
Dr: Assessment is acute vomiting, most likely dietary indiscretion or mild gastroenteritis. Differentials include pancreatitis and foreign body, but she is stable and abdomen is only mildly tense.
Dr: Plan: gave Cerenia injection in clinic. Dispense Cerenia 24 mg tablets, give 1 tablet PO once daily for 4 days. Feed a bland diet of boiled chicken and rice for 3 days then gradually transition back to normal food. No treats. If vomiting continues, becomes lethargic, has bloody diarrhea, or abdominal pain worsens, go to emergency clinic. Recheck in 3 to 5 days if not improving. Owner agreed to plan and understands discharge instructions.`;

  let audioFile: string | null = null;
  let audioMimeType: string | null = null;
  let audioOriginalName: string | null = null;
  const samplePath = path.join(ROOT, 'public', 'sample-visit.wav');
  if (fs.existsSync(samplePath)) {
    const destName = `${Date.now()}_${Math.random().toString(36).slice(2,8)}_sample-visit.wav`;
    fs.copyFileSync(samplePath, path.join(uploadsDir, destName));
    audioFile = destName;
    audioMimeType = 'audio/wav';
    audioOriginalName = 'sample-visit.wav';
  }

  const visit = createVisit({
    meta: demoMeta,
    transcript: demoTranscript,
    audioFile,
    audioMimeType,
    audioOriginalName,
    audioDurationSec: 75,
    status: 'draft',
  });
  res.status(201).json({ visit });
}));

// ---------- visits CRUD ----------
app.get('/api/visits', (_req, res) => {
  res.json({ visits: listVisits() });
});

app.post('/api/visits', (req, res) => {
  const meta = { ...emptyMeta(), ...parseMeta(req.body) };
  const visit = createVisit({ meta });
  res.status(201).json({ visit });
});

app.get('/api/visits/:id', (req, res) => {
  const visit = getVisit(paramId(req));
  if (!visit) return res.status(404).json({ error: 'Visit not found' });
  res.json({ visit });
});

app.put('/api/visits/:id', (req, res) => {
  const existing = getVisit(paramId(req));
  if (!existing) return res.status(404).json({ error: 'Visit not found' });
  const patch: Partial<Visit> = {};
  if (req.body?.meta) patch.meta = { ...existing.meta, ...parseMeta(req.body) } as VisitMeta;
  if (typeof req.body?.transcript === 'string') patch.transcript = req.body.transcript;
  if (typeof req.body?.transcriptRaw === 'string') patch.transcriptRaw = req.body.transcriptRaw;
  if (typeof req.body?.notes === 'string') patch.notes = req.body.notes;
  if (req.body?.soap) patch.soap = normalizeIncomingSoap(req.body.soap);
  if (typeof req.body?.avimarkNotes === 'string') patch.avimarkNotes = req.body.avimarkNotes;
  if (typeof req.body?.handoffText === 'string') patch.handoffText = req.body.handoffText;
  if (req.body?.transfer && typeof req.body.transfer === 'object') {
    const t = req.body.transfer;
    patch.transfer = {
      subjective: !!t.subjective,
      objective: !!t.objective,
      assessment: !!t.assessment,
      plan: !!t.plan,
    } as any;
  }
  if (typeof req.body?.enteredBy === 'string') patch.enteredBy = req.body.enteredBy;
  if (typeof req.body?.status === 'string') patch.status = req.body.status;
  if (req.body?.enteredAt === null || typeof req.body?.enteredAt === 'string') patch.enteredAt = req.body.enteredAt;
  if (req.body?.completedAt === null || typeof req.body?.completedAt === 'string') patch.completedAt = req.body.completedAt;
  if (typeof req.body?.audioDurationSec === 'number') patch.audioDurationSec = req.body.audioDurationSec;
  const updated = updateVisit(paramId(req), patch);
  res.json({ visit: updated });
});

app.delete('/api/visits/:id', (req, res) => {
  const ok = deleteVisit(paramId(req));
  if (!ok) return res.status(404).json({ error: 'Visit not found' });
  res.json({ ok: true });
});

// ---------- audio upload ----------
app.post('/api/visits/:id/audio', upload.single('audio'), (req, res) => {
  const existing = getVisit(paramId(req));
  if (!existing) {
    // clean up uploaded file if visit missing
    if (req.file?.path) try { fs.unlinkSync(req.file.path); } catch {}
    return res.status(404).json({ error: 'Visit not found' });
  }
  if (!req.file) return res.status(400).json({ error: 'No audio file uploaded' });

  // Repair clipped WebM headers from some browser MediaRecorder builds
  try { repairAudioFileOnDisk(req.file.path, req.file.mimetype); } catch {}

  // remove previous audio file
  if (existing.audioFile) {
    const oldPath = path.join(uploadsDir, path.basename(existing.audioFile));
    if (fs.existsSync(oldPath) && oldPath !== req.file.path) {
      try { fs.unlinkSync(oldPath); } catch {}
    }
  }

  const duration = req.body?.durationSec ? Number(req.body.durationSec) : null;
  const updated = updateVisit(paramId(req), {
    audioFile: req.file.filename,
    audioOriginalName: req.file.originalname || req.file.filename,
    audioMimeType: req.file.mimetype || 'audio/webm',
    audioDurationSec: Number.isFinite(duration as number) ? (duration as number) : existing.audioDurationSec,
    status: existing.status === 'entered' ? 'entered' : 'draft',
    error: null,
  });
  res.json({ visit: updated });
});

// serve uploaded audio (same-origin; simple)
app.get('/api/visits/:id/audio', (req, res) => {
  const visit = getVisit(paramId(req));
  if (!visit || !visit.audioFile) return res.status(404).json({ error: 'No audio for this visit' });
  const filePath = path.join(uploadsDir, path.basename(visit.audioFile));
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Audio file missing on disk' });
  try { repairAudioFileOnDisk(filePath, visit.audioMimeType); } catch {}
  res.setHeader('Content-Type', visit.audioMimeType || 'audio/webm');
  res.sendFile(filePath);
});

// ---------- transcribe recording (Gemini) ----------
app.post('/api/visits/:id/transcribe', asyncHandler(async (req, res) => {
  const visit = getVisit(paramId(req));
  if (!visit) return res.status(404).json({ error: 'Visit not found' });
  if (!visit.audioFile) return res.status(400).json({ error: 'Save a recording before transcribing.' });
  const audioPath = path.join(uploadsDir, path.basename(visit.audioFile));
  if (!fs.existsSync(audioPath)) return res.status(400).json({ error: 'Audio file missing on disk. Re-attach the recording.' });

  const transcript = await transcribeAudioWithGemini({
    apiKey: process.env.GEMINI_API_KEY || '',
    model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    audioPath,
    audioMimeType: visit.audioMimeType,
  });
  const keepStatus = ['soap_ready', 'entered', 'completed'].includes(visit.status);
  const updated = updateVisit(visit.id, {
    transcript,
    status: keepStatus ? visit.status : 'transcribed',
    error: null,
  });
  res.json({ visit: updated });
}));

// ---------- generate SOAP (Gemini) ----------
app.post('/api/visits/:id/generate', asyncHandler(async (req, res) => {
  const visit = getVisit(paramId(req));
  if (!visit) return res.status(404).json({ error: 'Visit not found' });

  const meta = { ...visit.meta, ...parseMeta(req.body) } as VisitMeta;
  const transcriptInput = typeof req.body?.transcript === 'string' ? req.body.transcript : visit.transcript;
  const notesInput = typeof req.body?.notes === 'string' ? req.body.notes : (visit as any).notes || '';
  const model = typeof req.body?.model === 'string' && req.body.model.trim() ? req.body.model.trim() : (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite');
  const sectionRaw = typeof req.body?.section === 'string' ? req.body.section : null;
  const allowedSections = ['subjective','objective','assessment','plan'];
  const section = sectionRaw && allowedSections.includes(sectionRaw) ? (sectionRaw as SoapSectionKey) : undefined;
  const existingSoap = req.body?.existingSoap ? normalizeIncomingSoap(req.body.existingSoap) : visit.soap;

  // Persist meta/transcript/notes before generation so nothing is lost on error
  updateVisit(visit.id, { meta, transcript: transcriptInput, notes: notesInput, error: null });

  // Prefer an existing transcript over re-sending the audio (faster and avoids
  // failing on audio when the clinician already supplied/reviewed a transcript).
  const audioPath = !String(transcriptInput || '').trim() && visit.audioFile
    ? path.join(uploadsDir, path.basename(visit.audioFile))
    : null;
  const result = await generateSoapWithGemini({
    apiKey: process.env.GEMINI_API_KEY || '',
    model,
    audioPath,
    audioMimeType: visit.audioMimeType,
    transcript: transcriptInput,
    notes: notesInput,
    meta,
    section,
    existingSoap,
  });

  const updated = updateVisit(visit.id, {
    meta,
    transcript: result.transcript || transcriptInput,
    transcriptRaw: result.rawText,
    soap: result.soap,
    modelUsed: result.modelUsed,
    status: 'soap_ready',
    error: null,
  });

  res.json({ visit: updated });
}));

// ---------- mark entered / status ----------
app.post('/api/visits/:id/status', (req, res) => {
  const visit = getVisit(paramId(req));
  if (!visit) return res.status(404).json({ error: 'Visit not found' });
  const status = req.body?.status;
  const allowed = ['draft', 'transcribed', 'soap_ready', 'entered', 'completed'];
  if (!allowed.includes(status)) return res.status(400).json({ error: 'Invalid status' });
  const patch: Partial<Visit> = { status };
  if (status === 'entered') {
    patch.enteredAt = new Date().toISOString();
    if (typeof req.body?.enteredBy === 'string') patch.enteredBy = req.body.enteredBy;
  } else if (status === 'completed') {
    patch.completedAt = new Date().toISOString();
    if (!visit.enteredAt) patch.enteredAt = new Date().toISOString();
  } else {
    patch.enteredAt = null;
    patch.completedAt = null;
  }
  const updated = updateVisit(visit.id, patch);
  res.json({ visit: updated });
});

// ---------- AVImark-formatted export (download) ----------
app.get('/api/visits/:id/export.txt', (req, res) => {
  const visit = getVisit(paramId(req));
  if (!visit) return res.status(404).send('Visit not found');
  const text = formatVisitForAvimark(visit);
  const name = safeName(`${visit.meta.visitDate || 'visit'}_${visit.meta.patientName || 'patient'}_SOAP.txt`);
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.send(text);
});

app.get('/api/export.txt', (req, res) => {
  const ids = typeof req.query.ids === 'string' ? req.query.ids.split(',').map(s => s.trim()).filter(Boolean) : null;
  const status = typeof req.query.status === 'string' ? req.query.status : null;
  let visits = listVisits();
  if (ids && ids.length) visits = visits.filter(v => ids.includes(v.id));
  if (status) visits = visits.filter(v => v.status === status);
  // oldest first for batch entry
  visits = [...visits].sort((a, b) => (a.createdAt > b.createdAt ? 1 : -1));
  const text = visits.map(formatVisitForAvimark).join('\n\n' + '='.repeat(72) + '\n\n');
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="soap-notes-batch.txt"`);
  res.send(text || 'No visits to export.');
});

function safeName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 120);
}

// ---------- static serving (production) ----------
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: err.message });
  }
  res.status(500).json({ error: err?.message || 'Server error' });
});

app.listen(PORT, () => {
  console.log(`VetScribe SOAP server running on http://localhost:${PORT}`);
  console.log(`Data dir: ${path.join(ROOT, 'data')}`);
  const cfg = getGeminiConfig();
  console.log(`Gemini key: ${cfg.hasGeminiKey ? 'configured' : 'NOT SET (set GEMINI_API_KEY in .env)'}`);
  console.log(`Gemini model: ${cfg.defaultModel}`);
});

// ---- formatting for AVImark handoff (server-side copy) ----
function formatVisitForAvimark(v: Visit): string {
  const m = v.meta;
  const s = v.soap;
  const lines: string[] = [];
  lines.push(`VETERINARY SOAP NOTE (AVImark handoff)`);
  lines.push(`----------------------------------------`);
  lines.push(`Patient: ${m.patientName || ''}   Species: ${m.species || ''}   Breed: ${m.breed || ''}`);
  lines.push(`Sex: ${m.sex || ''}   Age: ${m.age || ''}   Weight: ${m.weight || ''}`);
  lines.push(`Owner: ${m.ownerName || ''}   Phone: ${m.phone || ''}`);
  lines.push(`Visit: ${m.visitDate || ''} ${m.visitTime || ''}   Type: ${m.visitType || ''}`);
  lines.push(`Reason: ${m.reason || ''}`);
  if (m.presentingComplaint) lines.push(`Presenting complaint: ${m.presentingComplaint}`);
  lines.push('');
  lines.push(`S (Subjective)`);
  lines.push(`Chief complaint: ${s.subjective.chiefComplaint || ''}`);
  if (s.subjective.history) lines.push(`History: ${s.subjective.history}`);
  if (s.subjective.medications) lines.push(`Current meds: ${s.subjective.medications}`);
  if (s.subjective.allergies) lines.push(`Allergies: ${s.subjective.allergies}`);
  if (s.subjective.diet) lines.push(`Diet: ${s.subjective.diet}`);
  if (s.subjective.environment) lines.push(`Environment: ${s.subjective.environment}`);
  lines.push('');
  lines.push(`O (Objective)`);
  const vitals = [
    s.objective.attitude ? `Attitude: ${s.objective.attitude}` : '',
    s.objective.temperature ? `Temp: ${s.objective.temperature}` : '',
    s.objective.heartRate ? `HR: ${s.objective.heartRate}` : '',
    s.objective.respiratoryRate ? `RR: ${s.objective.respiratoryRate}` : '',
    s.objective.weight ? `Wt: ${s.objective.weight}` : '',
    s.objective.bcs ? `BCS: ${s.objective.bcs}` : '',
    s.objective.mmCrt ? `MM/CRT: ${s.objective.mmCrt}` : '',
    s.objective.hydration ? `Hydration: ${s.objective.hydration}` : '',
    s.objective.painScore ? `Pain: ${s.objective.painScore}` : '',
  ].filter(Boolean).join('   ');
  if (vitals) lines.push(vitals);
  if (s.objective.physicalExam) { lines.push(`Physical exam:`); lines.push(s.objective.physicalExam); }
  if (s.objective.diagnostics) { lines.push(`Diagnostics: ${s.objective.diagnostics}`); }
  lines.push('');
  lines.push(`A (Assessment)`);
  s.assessment.forEach((a, i) => {
    const n = s.assessment.length > 1 ? `${i + 1}. ` : '';
    lines.push(`${n}${a.problem || ''}`);
    if (a.differentials) lines.push(`   Differentials: ${a.differentials}`);
    if (a.rationale) lines.push(`   Rationale: ${a.rationale}`);
  });
  lines.push('');
  lines.push(`P (Plan)`);
  s.plan.forEach((p, i) => {
    const n = s.plan.length > 1 ? `${i + 1}. ` : '';
    const label = p.problem ? `${n}${p.problem}` : (s.plan.length > 1 ? `${n}Plan` : '');
    if (label) lines.push(label);
    if (p.diagnostics) lines.push(`   Dx: ${p.diagnostics}`);
    if (p.treatments) lines.push(`   Tx: ${p.treatments}`);
    if (p.medications) lines.push(`   Rx: ${p.medications}`);
    if (p.clientEducation) lines.push(`   Client ed: ${p.clientEducation}`);
    if (p.followUp) lines.push(`   Follow-up: ${p.followUp}`);
  });
  if (s.clientCommunication) { lines.push(''); lines.push(`Client communication: ${s.clientCommunication}`); }
  if (s.followUpSummary) { lines.push(`Follow-up summary: ${s.followUpSummary}`); }
  lines.push('');
  lines.push(`---`);
  lines.push(`Status: ${v.status}   Generated: ${v.updatedAt || ''}   Model: ${v.modelUsed || ''}`);
  lines.push(`Visit ID: ${v.id}`);
  return lines.join('\n');
}
