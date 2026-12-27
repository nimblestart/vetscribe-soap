import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatSoapSection, formatFullForAvimark, hasAnySoapContent } from '../src/lib/format';
import { EMPTY_SOAP, emptyMeta, emptyTransfer, type Visit } from '../src/lib/types';

function makeVisit(): Visit {
  const now = new Date().toISOString();
  return {
    id: 'v_test',
    status: 'soap_ready',
    createdAt: now,
    updatedAt: now,
    meta: { ...emptyMeta(), avimarkPatientId: '10482', patientName: 'Bella', ownerName: 'Sarah Johnson', reason: 'Vomiting' },
    transcript: '',
    transcriptRaw: '',
    notes: '',
    soap: structuredClone(EMPTY_SOAP),
    audioFile: null,
    audioOriginalName: null,
    audioMimeType: null,
    audioDurationSec: null,
    avimarkNotes: '',
    handoffText: '',
    transfer: emptyTransfer(),
    enteredBy: '',
    enteredAt: null,
    completedAt: null,
    modelUsed: null,
    error: null,
  };
}

test('copy formatting excludes empty fields and placeholder text', () => {
  const v = makeVisit();
  v.soap.subjective.chiefComplaint = 'Vomiting';
  v.soap.subjective.allergies = 'Not documented';
  v.soap.objective.temperature = '101.8 F';
  v.soap.objective.heartRate = 'N/A';
  v.soap.assessment = [{ problem: 'Acute vomiting', differentials: 'Not discussed', rationale: 'History supports mild GI upset' }];
  v.soap.plan = [{ problem: '', diagnostics: 'None documented', treatments: 'Cerenia injection', medications: '', clientEducation: '', followUp: 'Recheck in 3 days' }];
  v.soap.clientCommunication = 'Owner agreed to plan';
  v.soap.followUpSummary = '';

  const s = formatSoapSection('S', v);
  assert.match(s, /^S:\nChief complaint: Vomiting$/);
  assert.doesNotMatch(s, /Not documented|Allergies/);

  const o = formatSoapSection('O', v);
  assert.match(o, /Temp: 101\.8 F/);
  assert.doesNotMatch(o, /N\/A|HR:/);

  const a = formatSoapSection('A', v);
  assert.match(a, /Acute vomiting/);
  assert.match(a, /Rationale: History supports mild GI upset/);
  assert.doesNotMatch(a, /Not discussed|Differentials:/);

  const p = formatSoapSection('P', v);
  assert.match(p, /Tx: Cerenia injection/);
  assert.match(p, /Follow-up: Recheck in 3 days/);
  assert.match(p, /Client communication: Owner agreed to plan/);
  assert.doesNotMatch(p, /None documented|Dx:/);

  const full = formatFullForAvimark(v);
  assert.ok(full.indexOf('S:') < full.indexOf('O:'));
  assert.ok(full.indexOf('O:') < full.indexOf('A:'));
  assert.ok(full.indexOf('A:') < full.indexOf('P:'));
  assert.match(full, /AVImark ID: 10482/);
  assert.doesNotMatch(full, /Not documented|Not discussed|N\/A|None documented/);
});

test('empty SOAP produces only headings without invented clinical findings', () => {
  const v = makeVisit();
  assert.equal(hasAnySoapContent(v.soap), false);
  assert.equal(formatSoapSection('S', v), 'S:');
  assert.equal(formatSoapSection('O', v), 'O:');
  assert.equal(formatSoapSection('A', v), 'A:');
  assert.equal(formatSoapSection('P', v), 'P:');
});
