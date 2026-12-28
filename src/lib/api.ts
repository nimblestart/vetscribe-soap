import type { ConfigResponse, Visit, VisitMeta, SoapNote } from './types';

async function handle<T>(res: Response): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const data = isJson ? await res.json().catch(() => null) : await res.text().catch(() => null);
  if (!res.ok) {
    const msg = (data && typeof data === 'object' && 'error' in data && typeof (data as any).error === 'string')
      ? (data as any).error
      : (typeof data === 'string' && data ? data : `Request failed (${res.status})`);
    throw new Error(msg);
  }
  return data as T;
}

export async function getConfig(): Promise<ConfigResponse> {
  const res = await fetch('/api/config');
  return handle<ConfigResponse>(res);
}

export async function listVisits(): Promise<Visit[]> {
  const res = await fetch('/api/visits');
  const data = await handle<{ visits: Visit[] }>(res);
  return data.visits;
}

export async function createVisit(meta?: Partial<VisitMeta>): Promise<Visit> {
  const res = await fetch('/api/visits', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ meta: meta || {} }),
  });
  const data = await handle<{ visit: Visit }>(res);
  return data.visit;
}

export async function createDemoVisit(): Promise<Visit> {
  const res = await fetch('/api/demo', { method: 'POST' });
  const data = await handle<{ visit: Visit }>(res);
  return data.visit;
}

export async function getVisit(id: string): Promise<Visit> {
  const res = await fetch(`/api/visits/${encodeURIComponent(id)}`);
  const data = await handle<{ visit: Visit }>(res);
  return data.visit;
}

export async function updateVisit(id: string, patch: Partial<Visit> & { meta?: Partial<VisitMeta>; soap?: SoapNote }): Promise<Visit> {
  const res = await fetch(`/api/visits/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await handle<{ visit: Visit }>(res);
  return data.visit;
}

export async function deleteVisit(id: string): Promise<void> {
  const res = await fetch(`/api/visits/${encodeURIComponent(id)}`, { method: 'DELETE' });
  await handle<{ ok: boolean }>(res);
}

export async function uploadAudio(id: string, blob: Blob, durationSec?: number | null): Promise<Visit> {
  const fd = new FormData();
  const ext = mimeToExt(blob.type);
  const file = new File([blob], `visit-recording${ext}`, { type: blob.type || 'audio/webm' });
  fd.append('audio', file);
  if (durationSec != null && Number.isFinite(durationSec)) fd.append('durationSec', String(Math.round(durationSec)));
  const res = await fetch(`/api/visits/${encodeURIComponent(id)}/audio`, {
    method: 'POST',
    body: fd,
  });
  const data = await handle<{ visit: Visit }>(res);
  return data.visit;
}

export async function transcribeAudio(id: string): Promise<Visit> {
  const res = await fetch(`/api/visits/${encodeURIComponent(id)}/transcribe`, { method: 'POST' });
  const data = await handle<{ visit: Visit }>(res);
  return data.visit;
}

export async function generateSoap(id: string, payload: { transcript?: string; notes?: string; meta?: Partial<VisitMeta>; model?: string; section?: 'subjective'|'objective'|'assessment'|'plan'; existingSoap?: any }): Promise<Visit> {
  const res = await fetch(`/api/visits/${encodeURIComponent(id)}/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await handle<{ visit: Visit }>(res);
  return data.visit;
}

export async function setVisitStatus(id: string, status: Visit['status'], enteredBy?: string): Promise<Visit> {
  const res = await fetch(`/api/visits/${encodeURIComponent(id)}/status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status, enteredBy }),
  });
  const data = await handle<{ visit: Visit }>(res);
  return data.visit;
}

export function audioUrl(id: string): string {
  return `/api/visits/${encodeURIComponent(id)}/audio`;
}

export function exportUrl(id: string): string {
  return `/api/visits/${encodeURIComponent(id)}/export.txt`;
}

export function exportBatchUrl(params?: { ids?: string[]; status?: string }): string {
  const sp = new URLSearchParams();
  if (params?.ids?.length) sp.set('ids', params.ids.join(','));
  if (params?.status) sp.set('status', params.status);
  const q = sp.toString();
  return `/api/export.txt${q ? `?${q}` : ''}`;
}

function mimeToExt(mime: string): string {
  const m = (mime || '').toLowerCase();
  if (m.includes('mp4') || m.includes('m4a')) return '.m4a';
  if (m.includes('mpeg') || m.includes('mp3')) return '.mp3';
  if (m.includes('wav')) return '.wav';
  if (m.includes('ogg')) return '.ogg';
  if (m.includes('webm')) return '.webm';
  return '.webm';
}
