// Shared types used by both server and client.
// This file is copied/kept in sync by convention (kept small & flat).

export type VisitStatus = 'draft' | 'transcribed' | 'soap_ready' | 'entered' | 'completed';

export interface VisitMeta {
  avimarkPatientId: string;
  patientName: string;
  species: string;
  breed: string;
  sex: string;
  age: string;
  weight: string;
  ownerName: string;
  phone: string;
  visitDate: string;
  visitTime: string;
  visitType: string;
  reason: string;
  presentingComplaint: string;
}

export interface Subjective {
  chiefComplaint: string;
  history: string;
  medications: string;
  allergies: string;
  diet: string;
  environment: string;
}

export interface Objective {
  attitude: string;
  temperature: string;
  heartRate: string;
  respiratoryRate: string;
  weight: string;
  bcs: string;
  mmCrt: string;
  hydration: string;
  painScore: string;
  physicalExam: string; // freeform multi-line
  diagnostics: string; // in-house labs/imaging summary
}

export interface AssessmentItem {
  problem: string;
  differentials: string;
  rationale: string;
}

export interface PlanItem {
  problem: string;
  diagnostics: string;
  treatments: string;
  medications: string;
  clientEducation: string;
  followUp: string;
}

export interface SoapNote {
  subjective: Subjective;
  objective: Objective;
  assessment: AssessmentItem[];
  plan: PlanItem[];
  clientCommunication: string;
  followUpSummary: string;
}

export type SoapSectionKey = 'subjective' | 'objective' | 'assessment' | 'plan';

export interface SectionTransfer {
  subjective: boolean;
  objective: boolean;
  assessment: boolean;
  plan: boolean;
}

export interface Visit {
  id: string;
  status: VisitStatus;
  createdAt: string;
  updatedAt: string;
  meta: VisitMeta;
  transcript: string;
  transcriptRaw: string;
  notes: string; // manual additional clinical notes (separate from transcript)
  soap: SoapNote;
  audioFile: string | null;
  audioOriginalName: string | null;
  audioMimeType: string | null;
  audioDurationSec: number | null;
  avimarkNotes: string; // data entry notes / flags
  handoffText: string; // editable full handoff note
  transfer: SectionTransfer;
  enteredBy: string;
  enteredAt: string | null;
  completedAt: string | null;
  modelUsed: string | null;
  error: string | null;
}

export interface VisitsIndex {
  visits: Visit[];
}

export interface GenerateResponse {
  visit: Visit;
  warning?: string;
}

export interface ConfigResponse {
  hasGeminiKey: boolean;
  defaultModel: string;
  clinicName: string;
}

export const EMPTY_SOAP: SoapNote = {
  subjective: {
    chiefComplaint: '',
    history: '',
    medications: '',
    allergies: '',
    diet: '',
    environment: '',
  },
  objective: {
    attitude: '',
    temperature: '',
    heartRate: '',
    respiratoryRate: '',
    weight: '',
    bcs: '',
    mmCrt: '',
    hydration: '',
    painScore: '',
    physicalExam: '',
    diagnostics: '',
  },
  assessment: [{ problem: '', differentials: '', rationale: '' }],
  plan: [
    {
      problem: '',
      diagnostics: '',
      treatments: '',
      medications: '',
      clientEducation: '',
      followUp: '',
    },
  ],
  clientCommunication: '',
  followUpSummary: '',
};

export function emptyTransfer(): SectionTransfer {
  return { subjective: false, objective: false, assessment: false, plan: false };
}

export function emptyMeta(): VisitMeta {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const visitDate = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const visitTime = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  return {
    avimarkPatientId: '',
    patientName: '',
    species: 'Canine',
    breed: '',
    sex: '',
    age: '',
    weight: '',
    ownerName: '',
    phone: '',
    visitDate,
    visitTime,
    visitType: 'Outpatient exam',
    reason: '',
    presentingComplaint: '',
  };
}

export function makeId(): string {
  return `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export const VISIT_TYPES = [
  'Outpatient exam',
  'Sick visit',
  'Wellness / preventive care',
  'Vaccination',
  'Recheck',
  'New patient',
  'Pre-surgical consult',
  'Post-op recheck',
  'Dental consult',
  'Dermatology',
  'Urgent care / same-day',
  'Drop-off / technician appt',
  'Euthanasia / quality of life',
  'Phone consult (documented)',
  'Other',
] as const;

export const SPECIES_OPTIONS = ['Canine', 'Feline', 'Rabbit', 'Guinea pig', 'Ferret', 'Avian', 'Reptile', 'Other'] as const;

export const SEX_OPTIONS = ['M', 'MN', 'F', 'FS', 'Unknown'] as const;
