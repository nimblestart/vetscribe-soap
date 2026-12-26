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
    case 'completed': return 'Completed';
    default: return status;
  }
}

export function statusTone(status: Visit['status']): string {
  switch (status) {
    case 'draft': return 'bg-slate-100 text-slate-700 ring-slate-200';
    case 'transcribed': return 'bg-amber-50 text-amber-800 ring-amber-200';
    case 'soap_ready': return 'bg-teal-50 text-teal-800 ring-teal-200';
    case 'entered': return 'bg-emerald-50 text-emerald-800 ring-emerald-200';
    case 'completed': return 'bg-emerald-100 text-emerald-900 ring-emerald-300';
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

function clean(v?: string | null): string {
  const t = (v || '').trim();
  if (!t) return '';
  const lower = t.toLowerCase();
  if (['not documented','not discussed','not discussed/documented','n/a','na','none documented','unknown'].includes(lower)) return '';
  return t;
}

export function formatSoapSection(section: 'S' | 'O' | 'A' | 'P', v: Visit): string {
  const s = v.soap;
  if (section === 'S') {
    const lines: string[] = [];
    lines.push('S:');
    const cc=clean(s.subjective.chiefComplaint); if (cc) lines.push(`Chief complaint: ${cc}`);
    const h=clean(s.subjective.history); if (h) lines.push(`History: ${h}`);
    const meds=clean(s.subjective.medications); if (meds) lines.push(`Current medications: ${meds}`);
    const al=clean(s.subjective.allergies); if (al) lines.push(`Allergies: ${al}`);
    const diet=clean(s.subjective.diet); if (diet) lines.push(`Diet: ${diet}`);
    const env=clean(s.subjective.environment); if (env) lines.push(`Environment: ${env}`);
    return lines.join('\n').trim();
  }
  if (section === 'O') {
    const lines: string[] = [];
    lines.push('O:');
    const vitals = [
      clean(s.objective.attitude) ? `Attitude: ${clean(s.objective.attitude)}` : '',
      clean(s.objective.temperature) ? `Temp: ${clean(s.objective.temperature)}` : '',
      clean(s.objective.heartRate) ? `HR: ${clean(s.objective.heartRate)}` : '',
      clean(s.objective.respiratoryRate) ? `RR: ${clean(s.objective.respiratoryRate)}` : '',
      clean(s.objective.weight) ? `Wt: ${clean(s.objective.weight)}` : '',
      clean(s.objective.bcs) ? `BCS: ${clean(s.objective.bcs)}` : '',
      clean(s.objective.mmCrt) ? `MM/CRT: ${clean(s.objective.mmCrt)}` : '',
      clean(s.objective.hydration) ? `Hydration: ${clean(s.objective.hydration)}` : '',
      clean(s.objective.painScore) ? `Pain: ${clean(s.objective.painScore)}` : '',
    ].filter(Boolean);
    if (vitals.length) lines.push(vitals.join('   '));
    const pe=clean(s.objective.physicalExam); if (pe) { lines.push('Physical exam:'); lines.push(pe); }
    const dx=clean(s.objective.diagnostics); if (dx) { lines.push(`Diagnostics: ${dx}`); }
    return lines.join('\n').trim();
  }
  if (section === 'A') {
    const lines: string[] = [];
    lines.push('A:');
    s.assessment.forEach((a, i) => {
      const problem=clean(a.problem); const diff=clean(a.differentials); const rat=clean(a.rationale);
      if (!problem && !diff && !rat) return;
      const prefix = s.assessment.length > 1 ? `${i + 1}. ` : '';
      if (problem) lines.push(`${prefix}${problem}`);
      if (diff) lines.push(`   Differentials: ${diff}`);
      if (rat) lines.push(`   Rationale: ${rat}`);
    });
    return lines.join('\n').trim();
  }
  // P
  const lines: string[] = [];
  lines.push('P:');
  s.plan.forEach((p, i) => {
    const problem=clean(p.problem); const diagnostics=clean(p.diagnostics); const treatments=clean(p.treatments); const medications=clean(p.medications); const ed=clean(p.clientEducation); const fu=clean(p.followUp);
    if (!problem && !diagnostics && !treatments && !medications && !ed && !fu) return;
    const prefix = s.plan.length > 1 ? `${i + 1}. ` : '';
    const label = problem || (s.plan.length > 1 ? `Problem ${i + 1}` : '');
    if (label) lines.push(`${prefix}${label}`);
    if (diagnostics) lines.push(`   Dx: ${diagnostics}`);
    if (treatments) lines.push(`   Tx: ${treatments}`);
    if (medications) lines.push(`   Rx:\n${indentBlock(medications, '      ')}`);
    if (ed) lines.push(`   Client education: ${ed}`);
    if (fu) lines.push(`   Follow-up: ${fu}`);
  });
  const cc=clean(s.clientCommunication); if (cc) { lines.push('Client communication: ' + cc); }
  const fsu=clean(s.followUpSummary); if (fsu) { lines.push('Follow-up summary: ' + fsu); }
  return lines.join('\n').trim();
}

function indentBlock(text: string, indent: string): string {
  return text.split('\n').map(l => indent + l).join('\n');
}

export function formatFullForAvimark(v: Visit): string {
  const m = v.meta;
  const header: string[] = [];
  const patientLine = [`PATIENT: ${m.patientName || ''}`, m.avimarkPatientId ? `AVImark ID: ${m.avimarkPatientId}` : '', m.species || '', m.breed ? `(${m.breed})` : ''].filter(Boolean).join(' | ');
  header.push(patientLine);
  if (m.ownerName || m.phone) header.push(`OWNER: ${m.ownerName || ''}${m.phone ? ` (${m.phone})` : ''}`.trim());
  if (m.visitDate || m.visitTime || m.visitType) header.push(`DATE: ${m.visitDate || ''} ${m.visitTime || ''} | VISIT: ${m.visitType || ''}`.trim());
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

export function formatCompleteSoap(v: Visit): string {
  return formatFullForAvimark(v);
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
