import type { Visit, SoapNote } from './types';

export function formatDateTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function formatDateOnly(isoDate?: string | null): string {
  if (!isoDate) return '';
  // accept YYYY-MM-DD
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
  }
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

export function patientLabel(v: Visit): string {
  const name = v.meta.patientName?.trim() || 'Unnamed patient';
  const owner = v.meta.ownerName?.trim();
  return owner ? `${name} (${owner})` : name;
}

export function statusLabel(status: Visit['status']): string {
  switch (status) {
    case 'draft': return 'Draft';
    case 'transcribed': return 'Transcribed';
    case 'soap_ready': return 'SOAP ready';
    case 'entered': return 'Entered in AVImark';
    default: return status;
  }
}

export function statusTone(status: Visit['status']): string {
  switch (status) {
    case 'draft': return 'bg-slate-100 text-slate-700 ring-slate-200';
    case 'transcribed': return 'bg-amber-50 text-amber-800 ring-amber-200';
    case 'soap_ready': return 'bg-teal-50 text-teal-800 ring-teal-200';
    case 'entered': return 'bg-emerald-50 text-emerald-800 ring-emerald-200';
    default: return 'bg-slate-100 text-slate-700 ring-slate-200';
  }
}

export function formatDuration(sec?: number | null): string {
  if (sec == null || !Number.isFinite(sec) || sec < 0) return '';
  const s = Math.round(sec);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export function calcAgeFromDob(dob: string): string {
  // dob as YYYY-MM-DD
  const m = dob.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  const birth = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const now = new Date();
  if (isNaN(birth.getTime()) || birth > now) return '';
  let years = now.getFullYear() - birth.getFullYear();
  let months = now.getMonth() - birth.getMonth();
  if (now.getDate() < birth.getDate()) months -= 1;
  if (months < 0) { years -= 1; months += 12; }
  if (years <= 0 && months <= 0) return '<1 mo';
  if (years <= 0) return `${months} mo`;
  if (years < 2) return months > 0 ? `${years} yr ${months} mo` : `${years} yr`;
  return `${years} yr`;
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // fallback
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

export function formatSoapSection(section: 'S' | 'O' | 'A' | 'P', v: Visit): string {
  const s = v.soap;
  if (section === 'S') {
    const lines: string[] = [];
    lines.push('S:');
    if (s.subjective.chiefComplaint) lines.push(`Chief complaint: ${s.subjective.chiefComplaint}`);
    if (s.subjective.history) lines.push(`History: ${s.subjective.history}`);
    if (s.subjective.medications) lines.push(`Current medications: ${s.subjective.medications}`);
    if (s.subjective.allergies) lines.push(`Allergies: ${s.subjective.allergies}`);
    if (s.subjective.diet) lines.push(`Diet: ${s.subjective.diet}`);
    if (s.subjective.environment) lines.push(`Environment: ${s.subjective.environment}`);
    return lines.join('\n').trim();
  }
  if (section === 'O') {
    const lines: string[] = [];
    lines.push('O:');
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
    ].filter(Boolean);
    if (vitals.length) lines.push(vitals.join('   '));
    if (s.objective.physicalExam) { lines.push('Physical exam:'); lines.push(s.objective.physicalExam); }
    if (s.objective.diagnostics) { lines.push(`Diagnostics: ${s.objective.diagnostics}`); }
    return lines.join('\n').trim();
  }
  if (section === 'A') {
    const lines: string[] = [];
    lines.push('A:');
    s.assessment.forEach((a, i) => {
      const prefix = s.assessment.length > 1 ? `${i + 1}. ` : '';
      if (a.problem) lines.push(`${prefix}${a.problem}`);
      if (a.differentials) lines.push(`   Differentials: ${a.differentials}`);
      if (a.rationale) lines.push(`   Rationale: ${a.rationale}`);
    });
    return lines.join('\n').trim();
  }
  // P
  const lines: string[] = [];
  lines.push('P:');
  s.plan.forEach((p, i) => {
    const prefix = s.plan.length > 1 ? `${i + 1}. ` : '';
    const label = p.problem || (s.plan.length > 1 ? `Problem ${i + 1}` : '');
    if (label) lines.push(`${prefix}${label}`);
    if (p.diagnostics) lines.push(`   Dx: ${p.diagnostics}`);
    if (p.treatments) lines.push(`   Tx: ${p.treatments}`);
    if (p.medications) lines.push(`   Rx:\n${indentBlock(p.medications, '      ')}`);
    if (p.clientEducation) lines.push(`   Client education: ${p.clientEducation}`);
    if (p.followUp) lines.push(`   Follow-up: ${p.followUp}`);
  });
  if (s.clientCommunication) { lines.push('Client communication: ' + s.clientCommunication); }
  if (s.followUpSummary) { lines.push('Follow-up summary: ' + s.followUpSummary); }
  return lines.join('\n').trim();
}

function indentBlock(text: string, indent: string): string {
  return text.split('\n').map(l => indent + l).join('\n');
}

export function formatFullForAvimark(v: Visit): string {
  const m = v.meta;
  const header: string[] = [];
  header.push(`PATIENT: ${m.patientName || ''} | ${m.species || ''} ${m.breed ? `(${m.breed})` : ''} | ${m.sex || ''} | Age: ${m.age || ''} | Wt: ${m.weight || v.soap.objective.weight || ''}`);
  header.push(`OWNER: ${m.ownerName || ''}${m.phone ? ` (${m.phone})` : ''}`);
  header.push(`DATE: ${m.visitDate || ''} ${m.visitTime || ''} | VISIT: ${m.visitType || ''}`);
  if (m.reason) header.push(`REASON: ${m.reason}`);
  header.push('');

  const body = [
    formatSoapSection('S', v),
    '',
    formatSoapSection('O', v),
    '',
    formatSoapSection('A', v),
    '',
    formatSoapSection('P', v),
  ].join('\n');

  return [...header, body].join('\n').trim() + '\n';
}

export function hasAnySoapContent(soap: SoapNote): boolean {
  const s = soap;
  const strings = [
    s.subjective.chiefComplaint, s.subjective.history, s.subjective.medications, s.subjective.allergies, s.subjective.diet, s.subjective.environment,
    s.objective.attitude, s.objective.temperature, s.objective.heartRate, s.objective.respiratoryRate, s.objective.weight, s.objective.bcs, s.objective.mmCrt, s.objective.hydration, s.objective.painScore, s.objective.physicalExam, s.objective.diagnostics,
    s.clientCommunication, s.followUpSummary,
  ];
  if (strings.some(x => x && x.trim())) return true;
  if (s.assessment.some(a => a.problem || a.differentials || a.rationale)) return true;
  if (s.plan.some(p => p.problem || p.diagnostics || p.treatments || p.medications || p.clientEducation || p.followUp)) return true;
  return false;
}

export function downloadText(filename: string, text: string) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
