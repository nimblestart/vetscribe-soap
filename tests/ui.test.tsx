import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { EMPTY_SOAP, emptyMeta, emptyTransfer, type Visit } from '../src/lib/types';

// --- jsdom globals (must be installed before importing react-dom / App) ---
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'http://localhost:3001/',
});
Object.defineProperty(dom.window, 'isSecureContext', { value: true, configurable: true });
dom.window.scrollTo = () => {};
(dom.window as any).URL.createObjectURL = () => 'blob:mock';
(dom.window as any).URL.revokeObjectURL = () => {};
(URL as any).createObjectURL = () => 'blob:mock';
(URL as any).revokeObjectURL = () => {};

class FakeAudio {
  preload = '';
  duration = 3;
  onloadedmetadata: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(_value: string) { dom.window.setTimeout(() => this.onloadedmetadata?.(), 0); }
}
(dom.window as any).Audio = FakeAudio;

class FakeMediaRecorder {
  static isTypeSupported = () => true;
  state = 'inactive';
  mimeType = 'audio/webm';
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  instances: FakeMediaRecorder[] = [];
  constructor(_stream: unknown, _options?: unknown) { recorders.push(this); }
  start() { this.state = 'recording'; }
  pause() { this.state = 'paused'; }
  resume() { this.state = 'recording'; }
  stop() {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new dom.window.Blob(['audio'], { type: 'audio/webm' }) as unknown as Blob });
    this.onstop?.();
  }
}
const recorders: FakeMediaRecorder[] = [];
class FakeAudioContext {
  createMediaStreamSource() { return { connect() {} }; }
  createAnalyser() { return { fftSize: 256, frequencyBinCount: 128, getByteTimeDomainData() {} }; }
  close() { return Promise.resolve(); }
}
(dom.window as any).MediaRecorder = FakeMediaRecorder;
(dom.window as any).AudioContext = FakeAudioContext;
Object.defineProperty(dom.window.navigator, 'mediaDevices', {
  configurable: true,
  value: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) },
});

const g = globalThis as any;
g.window = dom.window;
g.document = dom.window.document;
Object.defineProperty(g, 'navigator', { value: dom.window.navigator, configurable: true });
g.HTMLElement = dom.window.HTMLElement;
g.HTMLInputElement = dom.window.HTMLInputElement;
g.HTMLTextAreaElement = dom.window.HTMLTextAreaElement;
g.Event = dom.window.Event;
g.MouseEvent = dom.window.MouseEvent;
g.Blob = dom.window.Blob;
g.File = dom.window.File;
g.FormData = dom.window.FormData;
g.Audio = FakeAudio;
g.MediaRecorder = FakeMediaRecorder;
g.AudioContext = FakeAudioContext;
g.IS_REACT_ACT_ENVIRONMENT = true;
g.requestAnimationFrame = (cb: FrameRequestCallback) => dom.window.setTimeout(() => cb(0), 16) as unknown as number;
g.cancelAnimationFrame = (id: number) => dom.window.clearTimeout(id);

const React = await import('react');
const { createRoot } = await import('react-dom/client');
const { act } = React;
const { default: App } = await import('../src/App');

// --- in-memory API stub ---
let visits: Visit[] = [];
let generateCalls: any[] = [];
let audioUploads = 0;
let confirmResult = true;

function makeVisit(patch: Partial<Visit> = {}): Visit {
  const now = new Date().toISOString();
  return {
    id: `v_${visits.length + 1}`,
    status: 'draft',
    createdAt: now,
    updatedAt: now,
    meta: emptyMeta(),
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
    ...patch,
  };
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}

g.fetch = async (url: string, init?: RequestInit) => {
  const path = String(url);
  const body = typeof init?.body === 'string' ? JSON.parse(init.body) : (init?.body || {});
  const method = init?.method || 'GET';
  const match = path.match(/^\/api\/visits\/([^/]+)(\/.*)?$/);
  if (path === '/api/config') return json({ hasGeminiKey: false, defaultModel: 'gemini-3.5-flash-lite', clinicName: 'Test Clinic' });
  if (path === '/api/visits' && method === 'GET') return json({ visits });
  if (path === '/api/visits' && method === 'POST') {
    const v = makeVisit({ meta: { ...emptyMeta(), ...(body.meta || {}) } });
    visits.unshift(v);
    return json({ visit: v }, 201);
  }
  if (path === '/api/demo' && method === 'POST') {
    const v = makeVisit({
      meta: { ...emptyMeta(), avimarkPatientId: 'DEMO-1001', patientName: 'Bella', ownerName: 'Sarah Johnson', reason: 'Vomiting' },
      transcript: "Dr: Hello.\nOwner: Bella vomited three times yesterday.",
      audioFile: 'sample.wav',
      audioOriginalName: 'sample-visit.wav',
      audioMimeType: 'audio/wav',
      audioDurationSec: 75,
    });
    visits.unshift(v);
    return json({ visit: v }, 201);
  }
  if (match) {
    const id = decodeURIComponent(match[1]);
    const sub = match[2] || '';
    const idx = visits.findIndex((v) => v.id === id);
    if (idx === -1) return json({ error: 'Visit not found' }, 404);
    const current = visits[idx];
    if (sub === '/audio' && method === 'POST') {
      audioUploads += 1;
      const duration = body instanceof FormData ? body.get('durationSec') : undefined;
      visits[idx] = { ...current, audioFile: 'recording.webm', audioDurationSec: duration ? Number(duration) : 3, updatedAt: new Date().toISOString() };
      return json({ visit: visits[idx] });
    }
    if (sub === '/generate' && method === 'POST') {
      generateCalls.push(body);
      const soap = structuredClone(current.soap);
      soap.subjective.chiefComplaint = 'Vomiting';
      soap.objective.attitude = 'BAR';
      soap.assessment = [{ problem: 'Acute vomiting', differentials: '', rationale: '' }];
      soap.plan = [{ problem: 'Acute vomiting', diagnostics: '', treatments: 'Cerenia injection', medications: '', clientEducation: '', followUp: '' }];
      visits[idx] = {
        ...current,
        meta: { ...current.meta, ...(body.meta || {}) },
        transcript: body.transcript || "Dr: On exam Bella is bright, alert and responsive.\nOwner: She vomited three times yesterday.",
        notes: body.notes ?? current.notes,
        soap,
        status: 'soap_ready',
        updatedAt: new Date().toISOString(),
      };
      return json({ visit: visits[idx] });
    }
    if (sub === '/status' && method === 'POST') {
      visits[idx] = { ...current, status: body.status, updatedAt: new Date().toISOString() };
      return json({ visit: visits[idx] });
    }
    if (!sub && method === 'GET') return json({ visit: current });
    if (!sub && method === 'PUT') {
      visits[idx] = { ...current, ...body, meta: { ...current.meta, ...(body.meta || {}) }, updatedAt: new Date().toISOString() };
      return json({ visit: visits[idx] });
    }
    if (!sub && method === 'DELETE') {
      visits.splice(idx, 1);
      return json({ ok: true });
    }
  }
  return json({ error: `Unhandled ${method} ${path}` }, 404);
};

let root: ReturnType<typeof createRoot>;
const container = dom.window.document.getElementById('root')!;

async function settle(ms = 0) {
  await act(async () => {
    if (ms) await new Promise((r) => dom.window.setTimeout(r, ms));
    else await Promise.resolve();
  });
}

function mount() {
  root = createRoot(container);
  act(() => { root.render(React.createElement(App)); });
  return settle();
}

function unmount() {
  act(() => { root.unmount(); });
  container.innerHTML = '';
}

function text() { return container.textContent || ''; }
function all(selector: string) { return Array.from(container.querySelectorAll<HTMLElement>(selector)); }
function byText(selector: string, label: string) {
  return all(selector).find((el) => (el.textContent || '').trim().includes(label));
}
function button(label: string) { return byText('button', label); }
function setValue(el: HTMLElement, value: string) {
  const proto = el.tagName === 'TEXTAREA' ? dom.window.HTMLTextAreaElement.prototype : dom.window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')!.set!;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
}
function click(el: HTMLElement | undefined) {
  assert.ok(el, 'Expected element to exist before clicking');
  act(() => { el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })); });
}

beforeEach(() => {
  visits = [];
  generateCalls = [];
  audioUploads = 0;
  confirmResult = true;
  recorders.length = 0;
  dom.window.confirm = () => confirmResult;
});

afterEach(() => { unmount(); });

// --- tests ---

test('empty patient ID disables recording and generation and shows required message', async () => {
  visits.push(makeVisit());
  await mount();

  assert.ok(byText('span', 'Patient reference is required to start recording, upload audio, or generate a SOAP note.'));
  const mic = container.querySelector<HTMLButtonElement>('button[aria-label="Start recording"]');
  assert.equal(mic?.disabled, true);
  const uploadInput = container.querySelector<HTMLInputElement>('input[type="file"]');
  assert.equal(uploadInput?.disabled, true);
  const generate = button('Generate SOAP note');
  assert.equal((generate as HTMLButtonElement)?.disabled, true);
  assert.ok(byText('p', 'Enter an AVImark Patient ID above to enable recording and SOAP generation.'));
});

test('valid patient ID enables recording/upload; generation requires source material', async () => {
  visits.push(makeVisit());
  await mount();

  const idInput = container.querySelector<HTMLInputElement>('input[placeholder="e.g. 10482"]');
  assert.ok(idInput);
  setValue(idInput!, '10482');
  await settle();

  const mic = container.querySelector<HTMLButtonElement>('button[aria-label="Start recording"]');
  assert.equal(mic?.disabled, false);
  const uploadInput = container.querySelector<HTMLInputElement>('input[type="file"]');
  assert.equal(uploadInput?.disabled, false);
  const generate = button('Generate SOAP note') as HTMLButtonElement;
  assert.equal(generate.disabled, true);
  assert.ok(byText('p', 'Record or upload audio, enter a transcript, or add clinical notes to enable SOAP generation.'));

  setValue(container.querySelector<HTMLTextAreaElement>('#clinical-notes')!, 'Vitals stable; gave Cerenia.');
  await settle();
  assert.equal((button('Generate SOAP note') as HTMLButtonElement).disabled, false);

  // New visit validation: cannot start another blank visit while ID is empty
  setValue(container.querySelector<HTMLInputElement>('input[aria-invalid="true"]')!, '');
  await settle();
  click(byText('button', 'History'));
  await settle();
  click(button('New visit'));
  await settle();
  assert.equal(visits.length, 1);
  assert.ok(byText('div', 'Enter the AVImark Patient ID for the current visit before starting a new visit.'));
});

test('start, pause, resume and stop recording auto-saves audio', async () => {
  visits.push(makeVisit({ meta: { ...emptyMeta(), avimarkPatientId: '10482' } }));
  await mount();

  click(container.querySelector('button[aria-label="Start recording"]')!);
  await settle();
  assert.equal(recorders.length, 1);
  assert.equal(recorders[0].state, 'recording');
  assert.ok(byText('div', 'Recording — tap stop to save.'));

  click(container.querySelector('button[aria-label="Pause recording"]')!);
  assert.equal(recorders[0].state, 'paused');
  assert.ok(byText('span', 'Paused'));

  click(container.querySelector('button[aria-label="Resume recording"]')!);
  assert.equal(recorders[0].state, 'recording');

  click(container.querySelector('button[aria-label="Stop recording"]')!);
  await settle(20);
  assert.equal(audioUploads, 1);
  assert.equal(visits[0].audioFile, 'recording.webm');
  assert.ok(byText('div', 'Saved recording'));
});

test('audio upload works as a secondary action', async () => {
  visits.push(makeVisit({ meta: { ...emptyMeta(), avimarkPatientId: '10482' } }));
  await mount();

  const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
  const file = new dom.window.File(['audio-bytes'], 'visit.wav', { type: 'audio/wav' });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  act(() => { input.dispatchEvent(new dom.window.Event('change', { bubbles: true })); });
  await settle(20);
  assert.equal(audioUploads, 1);
  assert.equal(visits[0].audioFile, 'recording.webm');
});

test('transcript is compact before transcription, expandable and editable afterwards', async () => {
  visits.push(makeVisit({
    meta: { ...emptyMeta(), avimarkPatientId: '10482' },
    notes: 'Bland diet discussed.',
  }));
  await mount();

  assert.ok(byText('div', 'Transcript will appear here after recording and transcription.'));
  assert.equal(container.querySelector('#auto-transcript'), null);
  assert.ok(button('Enter transcript manually'));

  // Manual transcript fallback
  click(button('Enter transcript manually'));
  assert.ok(container.querySelector('#auto-transcript'));
  // Remove manual text and generate to get automatic transcript
  setValue(container.querySelector<HTMLTextAreaElement>('#auto-transcript')!, '');
  click(button('Generate SOAP note'));
  await settle(20);

  // Generation moves to Stage 2; return to Stage 1 to inspect transcript
  assert.ok(byText('h3', 'Review SOAP'));
  click(button('Back to recording/details'));
  await settle();

  const transcript = container.querySelector<HTMLTextAreaElement>('#auto-transcript');
  assert.ok(transcript);
  assert.match(transcript!.value, /Dr:/);
  assert.match(transcript!.value, /Owner:/);
  assert.ok(byText('span', 'Auto-generated'));
  const expandButtons = all('button').filter((b) => b.textContent?.trim() === 'Expand');
  assert.equal(expandButtons.length, 2); // notes and transcript each have an expand control
  click(expandButtons[1]);
  assert.match(transcript!.className, /min-h-\[300px\]/);
  setValue(transcript!, 'Dr: Corrected transcription error.\nOwner: Vomiting since yesterday.');
  assert.equal(transcript!.value, 'Dr: Corrected transcription error.\nOwner: Vomiting since yesterday.');
});

test('additional clinical notes remain separate, editable and expandable', async () => {
  visits.push(makeVisit({ meta: { ...emptyMeta(), avimarkPatientId: '10482' } }));
  await mount();

  const notes = container.querySelector<HTMLTextAreaElement>('#clinical-notes')!;
  assert.ok(notes);
  assert.match(notes.className, /min-h-\[110px\]/);
  setValue(notes, 'Temp 101.8 F, HR 110, Cerenia 24 mg PO q24h x 4 days.');
  assert.equal(container.querySelector<HTMLTextAreaElement>('#clinical-notes')!.value, 'Temp 101.8 F, HR 110, Cerenia 24 mg PO q24h x 4 days.');
  assert.equal(container.querySelector('#auto-transcript'), null);

  const expandButtons = all('button').filter((b) => b.textContent?.trim() === 'Expand');
  assert.equal(expandButtons.length, 1);
  click(expandButtons[0]);
  assert.match(container.querySelector<HTMLTextAreaElement>('#clinical-notes')!.className, /min-h-\[300px\]/);
});

test('generate SOAP shows exact description, transitions to Review SOAP and back without data loss', async () => {
  visits.push(makeVisit({
    meta: { ...emptyMeta(), avimarkPatientId: '10482', patientName: 'Bella' },
    notes: 'Owner reports decreased appetite.',
    audioFile: 'recording.webm',
    audioDurationSec: 92,
  }));
  await mount();

  assert.ok(text().includes('Uses the recording, transcript and additional notes. Review the generated note before copying it into AVImark.'));
  assert.equal(text().includes('You?ll'), false);
  assert.equal(text().includes('Loading?'), false);

  click(button('Generate SOAP note'));
  await settle(20);
  assert.equal(generateCalls.length, 1);
  assert.equal(generateCalls[0].notes, 'Owner reports decreased appetite.');

  assert.ok(byText('h3', 'Review SOAP'));
  assert.ok(text().includes('AVImark ID: 10482'));
  assert.ok(text().includes('1:32'));
  assert.ok(button('Copy Complete SOAP'));

  click(button('Back to recording/details'));
  await settle();
  assert.equal(container.querySelector<HTMLTextAreaElement>('#clinical-notes')!.value, 'Owner reports decreased appetite.');
  assert.ok(byText('div', 'Saved recording'));
  assert.ok(text().includes('1:32'));
});

test('saving and reopening an unfinished visit preserves notes, transcript and audio', async () => {
  visits.push(makeVisit({ meta: { ...emptyMeta(), avimarkPatientId: '10482', patientName: 'Bella' } }));
  await mount();

  setValue(container.querySelector<HTMLTextAreaElement>('#clinical-notes')!, 'Vitals: T 101.8, HR 110.');
  click(button('Enter transcript manually'));
  setValue(container.querySelector<HTMLTextAreaElement>('#auto-transcript')!, 'Dr: Exam normal.\nOwner: Eating less.');
  const file = new dom.window.File(['audio-bytes'], 'visit.wav', { type: 'audio/wav' });
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  act(() => { input.dispatchEvent(new dom.window.Event('change', { bubbles: true })); });
  await settle(20);
  click(button('Save'));
  await settle(20);
  unmount();

  // Reopen the saved visit from History
  await mount();
  click(byText('button', 'History'));
  await settle();
  click(button('Open'));
  await settle();

  assert.equal(container.querySelector<HTMLTextAreaElement>('#clinical-notes')!.value, 'Vitals: T 101.8, HR 110.');
  assert.match(container.querySelector<HTMLTextAreaElement>('#auto-transcript')!.value, /Dr: Exam normal/);
  assert.ok(byText('div', 'Saved recording'));
  assert.equal((button('Generate SOAP note') as HTMLButtonElement).disabled, false);
});

test('delete requires confirmation and removes the visit', async () => {
  visits.push(makeVisit({ meta: { ...emptyMeta(), avimarkPatientId: '10482', patientName: 'Bella' } }));
  await mount();

  confirmResult = false;
  click(button('Delete'));
  await settle();
  assert.equal(visits.length, 1);

  confirmResult = true;
  click(button('Delete'));
  await settle(20);
  assert.equal(visits.length, 0);
});

test('header keeps only one New Visit navigation control', async () => {
  visits.push(makeVisit());
  await mount();
  const header = container.querySelector('header')!;
  const nav = header.querySelector('nav')!;
  const navNewVisitButtons = Array.from(nav.querySelectorAll('button')).filter((b) => b.textContent?.trim() === 'New Visit');
  assert.equal(navNewVisitButtons.length, 1);
  // No redundant "New visit" button in the header actions area
  const headerActions = header.querySelector('.ml-auto')!;
  assert.equal(Array.from(headerActions.querySelectorAll('button')).some((b) => /new visit/i.test(b.textContent || '')), false);
  assert.ok(nav.textContent?.includes('Visit History'));
  assert.ok(nav.textContent?.includes('Settings'));
});
