import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EMPTY_SOAP, emptyMeta, makeId, type Visit, type VisitStatus, type VisitsIndex } from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const DB_PATH = path.join(DATA_DIR, 'visits.json');

function ensureDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  if (!fs.existsSync(DB_PATH)) {
    fs.writeFileSync(DB_PATH, JSON.stringify({ visits: [] } satisfies VisitsIndex, null, 2));
  }
}

function readDb(): VisitsIndex {
  ensureDirs();
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as VisitsIndex;
    if (!parsed || !Array.isArray(parsed.visits)) return { visits: [] };
    return parsed;
  } catch {
    return { visits: [] };
  }
}

function writeDb(db: VisitsIndex) {
  ensureDirs();
  const tmp = DB_PATH + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_PATH);
}

export function getUploadsDir() {
  ensureDirs();
  return UPLOADS_DIR;
}

export function listVisits(): Visit[] {
  const db = readDb();
  // newest first
  return [...db.visits].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
}

export function getVisit(id: string): Visit | undefined {
  return readDb().visits.find((v) => v.id === id);
}

export function createVisit(partial?: Partial<Visit>): Visit {
  const now = new Date().toISOString();
  const visit: Visit = {
    id: makeId(),
    status: 'draft',
    createdAt: now,
    updatedAt: now,
    meta: { ...emptyMeta(), ...(partial?.meta || {}) },
    transcript: partial?.transcript ?? '',
    transcriptRaw: partial?.transcriptRaw ?? '',
    soap: partial?.soap ?? structuredClone(EMPTY_SOAP),
    audioFile: partial?.audioFile ?? null,
    audioOriginalName: partial?.audioOriginalName ?? null,
    audioMimeType: partial?.audioMimeType ?? null,
    audioDurationSec: partial?.audioDurationSec ?? null,
    avimarkNotes: partial?.avimarkNotes ?? '',
    handoffText: partial?.handoffText ?? '',
    enteredBy: partial?.enteredBy ?? '',
    enteredAt: partial?.enteredAt ?? null,
    modelUsed: partial?.modelUsed ?? null,
    error: null,
  };
  const db = readDb();
  db.visits.push(visit);
  writeDb(db);
  return visit;
}

export function updateVisit(id: string, patch: Partial<Visit>): Visit | undefined {
  const db = readDb();
  const idx = db.visits.findIndex((v) => v.id === id);
  if (idx === -1) return undefined;
  const current = db.visits[idx];
  const next: Visit = {
    ...current,
    ...patch,
    meta: patch.meta ? { ...current.meta, ...patch.meta } : current.meta,
    soap: patch.soap ? mergeSoap(current.soap, patch.soap) : current.soap,
    handoffText: patch.handoffText !== undefined ? patch.handoffText : current.handoffText,
    updatedAt: new Date().toISOString(),
  };
  // status sanity: if enteredAt set, keep status unless explicitly changed
  if (patch.status === 'entered' && !next.enteredAt) {
    next.enteredAt = new Date().toISOString();
  }
  if (patch.status && patch.status !== 'entered') {
    // preserve enteredAt? no - if moved back, clear
    if (current.status === 'entered') next.enteredAt = null;
  }
  db.visits[idx] = next;
  writeDb(db);
  return next;
}

export function deleteVisit(id: string): boolean {
  const db = readDb();
  const idx = db.visits.findIndex((v) => v.id === id);
  if (idx === -1) return false;
  const [removed] = db.visits.splice(idx, 1);
  writeDb(db);
  // clean up audio file
  if (removed.audioFile) {
    const p = path.join(getUploadsDir(), path.basename(removed.audioFile));
    if (fs.existsSync(p)) {
      try { fs.unlinkSync(p); } catch { /* ignore */ }
    }
  }
  return true;
}

function mergeSoap(current: Visit['soap'], patch: Visit['soap']): Visit['soap'] {
  // Patch is expected to be a full soap object from client; but be defensive.
  return {
    subjective: { ...current.subjective, ...(patch.subjective || {}) },
    objective: { ...current.objective, ...(patch.objective || {}) },
    assessment: Array.isArray(patch.assessment) ? patch.assessment : current.assessment,
    plan: Array.isArray(patch.plan) ? patch.plan : current.plan,
    clientCommunication: patch.clientCommunication ?? current.clientCommunication,
    followUpSummary: patch.followUpSummary ?? current.followUpSummary,
  };
}

export function setVisitStatus(id: string, status: VisitStatus, extra?: Partial<Visit>): Visit | undefined {
  return updateVisit(id, { status, ...extra });
}
