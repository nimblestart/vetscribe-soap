import fs from 'node:fs';
import path from 'node:path';
import { readAudioFile } from './audio.js';
import { EMPTY_SOAP, type SoapNote, type SoapSectionKey, type VisitMeta } from './types.js';

export interface GeminiGenerateArgs {
  apiKey: string;
  model: string;
  audioPath?: string | null;
  audioMimeType?: string | null;
  transcript?: string | null;
  notes?: string | null; // manual staff-entered clinical notes (separate from transcript)
  meta: VisitMeta;
  section?: SoapSectionKey; // when set, regenerate only this section
  existingSoap?: SoapNote;  // used when regenerating a single section
}

export interface GeminiGenerateResult {
  transcript: string;
  soap: SoapNote;
  modelUsed: string;
  rawText: string;
}

const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const MAX_AUDIO_BYTES = 18 * 1024 * 1024;
const SUPPORTED_AUDIO_MIMES = new Set([
  'audio/wav', 'audio/mp3', 'audio/mpeg', 'audio/aiff', 'audio/aac',
  'audio/ogg', 'audio/flac', 'audio/mp4', 'audio/m4a', 'audio/webm',
]);

function isSupportedAudioMime(mimeType: string): boolean {
  return SUPPORTED_AUDIO_MIMES.has(mimeType) || mimeType === 'video/webm';
}

function prepareAudio(filePath: string, mimeType?: string | null): { mimeType: string; data: string } {
  const audioBytes = readAudioFile(filePath, mimeType);
  if (!audioBytes.length) {
    throw new Error('The attached recording is empty. Record or upload audio again.');
  }
  if (audioBytes.length > MAX_AUDIO_BYTES) {
    throw new Error(
      `Audio file is too large for direct Gemini upload (${(audioBytes.length / (1024 * 1024)).toFixed(1)} MB). ` +
        `Try a shorter recording (under ~15 minutes), or paste a transcript instead.`,
    );
  }
  const mime = mimeType || guessMimeFromPath(filePath);
  if (!isSupportedAudioMime(mime)) {
    throw new Error(`Unsupported audio format (${mime}). Upload a WebM, WAV, MP3, M4A, OGG, or FLAC file.`);
  }
  return {
    mimeType: mime === 'video/webm' ? 'audio/webm' : mime,
    data: audioBytes.toString('base64'),
  };
}

function getModel(model?: string): string {
  let m = (model || process.env.GEMINI_MODEL || DEFAULT_MODEL).trim();
  // Accept "models/..." or plain model id
  m = m.replace(/^models\//, '');
  return m || DEFAULT_MODEL;
}

export function getGeminiConfig() {
  return {
    hasGeminiKey: Boolean((process.env.GEMINI_API_KEY || '').trim()),
    defaultModel: getModel(),
    clinicName: (process.env.CLINIC_NAME || 'Taylor Veterinary Clinic').trim(),
  };
}

function buildPrompt(meta: VisitMeta, transcript: string, notes: string, hasAudio: boolean): string {
  const metaBlock = [
    `Patient: ${meta.patientName || '(not provided)'}`,
    `Species: ${meta.species || '(not provided)'}`,
    `Breed: ${meta.breed || '(not provided)'}`,
    `Sex: ${meta.sex || '(not provided)'}`,
    `Age: ${meta.age || '(not provided)'}`,
    `Weight: ${meta.weight || '(not provided)'}`,
    `Owner: ${meta.ownerName || '(not provided)'}`,
    `Visit date: ${meta.visitDate || '(not provided)'} ${meta.visitTime || ''}`.trim(),
    `Visit type: ${meta.visitType || '(not provided)'}`,
    `Reason for visit (from intake): ${meta.reason || '(not provided)'}`,
    `Presenting complaint (from intake): ${meta.presentingComplaint || '(not provided)'}`,
  ].join('\n');

  const sourceInstruction = hasAudio
    ? `You are given an audio recording of a small-animal veterinary client visit. First, transcribe the visit faithfully (speaker-attributed when possible, e.g. "Dr:", "Owner:"). Then produce structured SOAP notes based on the audio and the intake context. If the transcript is unclear, make the best clinical interpretation and note uncertainty in the relevant field (do NOT invent facts).`
    : `You are given a transcript and/or staff notes from a small-animal veterinary client visit. Produce structured SOAP notes based only on the provided source material and the intake context. Do NOT invent facts; if information is missing, leave the field as an empty string.`;

  return `You are an expert small-animal veterinary medical scribe. Your job is to create accurate, complete, AVImark-ready SOAP notes.

${sourceInstruction}

INTAKE CONTEXT (use to fill metadata/known facts; the recording/transcript is the source of truth for what happened):
${metaBlock}

OUTPUT RULES (critical):
- Return ONLY valid JSON. No markdown, no code fences, no commentary.
- The JSON MUST match this exact schema:
{
  "transcript": "string (clean readable transcript; if audio was provided include the full transcript here; if text was provided you may clean it up lightly)",
  "soap": {
    "subjective": {
      "chiefComplaint": "string",
      "history": "string (HPI, duration, progression, relevant history)",
      "medications": "string (current meds/supplements/preventives; include dose/frequency if stated)",
      "allergies": "string",
      "diet": "string",
      "environment": "string (indoor/outdoor, other pets, travel/exposure as relevant)"
    },
    "objective": {
      "attitude": "string (BAR/QAR/depressed etc.)",
      "temperature": "string (include units if stated, e.g. 101.2 F)",
      "heartRate": "string (e.g. 120 bpm)",
      "respiratoryRate": "string (e.g. 24 brpm)",
      "weight": "string (include units, e.g. 12.4 kg / 27.3 lb)",
      "bcs": "string (e.g. 5/9)",
      "mmCrt": "string (e.g. Pink, moist, CRT <2s)",
      "hydration": "string",
      "painScore": "string",
      "physicalExam": "string (multi-line; organize by system: General, EENT, CV, Resp, GI/Abd, MSK, Neuro, Skin, LN, UG as applicable; use '- ' bullets or short lines)",
      "diagnostics": "string (in-house or external results mentioned: fecal, 4Dx, CBC/chem, UA, rads, etc.)"
    },
    "assessment": [
      {
        "problem": "string (problem/diagnosis name)",
        "differentials": "string (if applicable)",
        "rationale": "string (brief clinical reasoning/evidence)"
      }
    ],
    "plan": [
      {
        "problem": "string (matches assessment problem when possible)",
        "diagnostics": "string",
        "treatments": "string (procedures performed, vaccines given with site/lot if stated, etc.)",
        "medications": "string (ONE med per line preferred: name, dose, route, frequency, duration, instructions)",
        "clientEducation": "string",
        "followUp": "string (recheck timing, when to return, ER warnings)"
      }
    ],
    "clientCommunication": "string (what was discussed/agreed with owner, consent/declines, estimates mentioned)",
    "followUpSummary": "string (concise single-line follow-up for AVImark callback/reminder)"
  }
}

STYLE GUIDELINES:
- Be clinically precise and concise. Use standard veterinary abbreviations where appropriate (BAR, WNL, OU/OS/OD, AU/AS/AD, NSF, H/L, etc.).
- Do NOT fabricate vitals, exam findings, diagnoses, or medications. Only include what is supported by the audio/transcript/intake.
- If a value was not mentioned or not supported by the source, use an empty string "". Do NOT write "Not documented", "Not discussed", "N/A", or similar placeholders.
- The physicalExam should be easy for a data entry person to paste into AVImark.
- For medications, format clearly for AVImark entry (drug name, strength/dose, route, frequency, duration, quantity if stated).
- assessment and plan should contain at least 1 item. Use the presenting complaint as the problem if no diagnosis is stated.
- - Never invent vitals, exam findings, diagnoses, medications, dosages, or treatment recommendations.
Keep transcript readable but do not omit clinically relevant details.

${transcript ? `TRANSCRIPT (from recording; may contain speaker labels):\n${transcript}` : ''}
${notes ? `ADDITIONAL CLINICAL NOTES (staff-entered; use as supporting context):\n${notes}` : ''}
`;
}

function extractJson(text: string): any {
  // Try direct parse
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    // try to extract the first JSON object
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) {
      const slice = trimmed.slice(start, end + 1);
      return JSON.parse(slice);
    }
    throw new Error('Model did not return valid JSON.');
  }
}

function normalizeSoap(raw: any): SoapNote {
  const base = structuredClone(EMPTY_SOAP);
  const s = raw?.soap && typeof raw.soap === 'object' ? raw.soap : raw;
  if (!s || typeof s !== 'object') return base;

  const subj = s.subjective || {};
  const obj = s.objective || {};
  base.subjective = {
    chiefComplaint: str(subj.chiefComplaint),
    history: str(subj.history),
    medications: str(subj.medications),
    allergies: str(subj.allergies),
    diet: str(subj.diet),
    environment: str(subj.environment),
  };
  base.objective = {
    attitude: str(obj.attitude),
    temperature: str(obj.temperature),
    heartRate: str(obj.heartRate),
    respiratoryRate: str(obj.respiratoryRate),
    weight: str(obj.weight),
    bcs: str(obj.bcs),
    mmCrt: str(obj.mmCrt),
    hydration: str(obj.hydration),
    painScore: str(obj.painScore),
    physicalExam: str(obj.physicalExam),
    diagnostics: str(obj.diagnostics),
  };

  const assessment = Array.isArray(s.assessment) ? s.assessment : [];
  base.assessment = assessment.length
    ? assessment.map((a: any) => ({
        problem: str(a?.problem),
        differentials: str(a?.differentials),
        rationale: str(a?.rationale),
      }))
    : base.assessment;

  const plan = Array.isArray(s.plan) ? s.plan : [];
  base.plan = plan.length
    ? plan.map((p: any) => ({
        problem: str(p?.problem),
        diagnostics: str(p?.diagnostics),
        treatments: str(p?.treatments),
        medications: str(p?.medications),
        clientEducation: str(p?.clientEducation),
        followUp: str(p?.followUp),
      }))
    : base.plan;

  base.clientCommunication = str(s.clientCommunication);
  base.followUpSummary = str(s.followUpSummary);
  return base;
}

function str(v: any): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v.trim();
  if (Array.isArray(v)) return v.map(str).filter(Boolean).join('\n');
  if (typeof v === 'object') {
    // flatten simple objects into readable lines
    return Object.entries(v)
      .map(([k, val]) => {
        const sv = str(val);
        return sv ? `${k}: ${sv}` : '';
      })
      .filter(Boolean)
      .join('\n');
  }
  return String(v).trim();
}

async function callGemini(apiKey: string, model: string, body: any): Promise<any> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let data: any;
  try { data = JSON.parse(text); } catch { data = { raw: text }; }
  if (!res.ok) {
    const msg = data?.error?.message || data?.error?.status || text || `Gemini API error (${res.status})`;
    const err = new Error(msg);
    (err as any).status = res.status;
    (err as any).data = data;
    throw err;
  }
  return data;
}

function pickText(data: any): string {
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .map((p: any) => (typeof p?.text === 'string' ? p.text : ''))
    .filter(Boolean)
    .join('\n')
    .trim();
}

export async function generateSoapDemoFallback(args: Omit<GeminiGenerateArgs, 'apiKey'>): Promise<GeminiGenerateResult> {
  const transcript = (args.transcript || '').trim();
  const m = args.meta;
  const name = m.patientName || 'Patient';
  const complaint = m.presentingComplaint || m.reason || 'Presenting concern discussed during visit';
  const soap: SoapNote = {
    subjective: {
      chiefComplaint: m.reason || complaint,
      history: transcript
        ? `Owner reports: ${complaint}.\n\nTranscript summary (demo mode - review/edit):\n${transcript.slice(0, 1200)}${transcript.length > 1200 ? 'â€¦' : ''}`
        : `Owner reports: ${complaint}.`,
      medications: /heartgard/i.test(transcript) ? 'Heartgard monthly (per owner).' : '',
      allergies: /no known allergies/i.test(transcript) ? 'No known allergies reported.' : '',
      diet: /purina/i.test(transcript) ? 'Purina Pro Plan adult (per owner).' : '',
      environment: /indoor/i.test(transcript) ? 'Indoor/outdoor; lives with other dog(s).' : '',
    },
    objective: {
      attitude: /bright, alert/i.test(transcript) ? 'BAR (bright, alert, responsive)' : '',
      temperature: (transcript.match(/(\d{2,3}\.\d)\s*F/i)?.[1] ? transcript.match(/(\d{2,3}\.\d)\s*F/i)![1] + ' F' : ''),
      heartRate: (transcript.match(/(\d{2,3})\s*bpm/i)?.[1] ? transcript.match(/(\d{2,3})\s*bpm/i)![1] + ' bpm' : ''),
      respiratoryRate: (transcript.match(/(\d{2,3})\s*brpm/i)?.[1] ? transcript.match(/(\d{2,3})\s*brpm/i)![1] + ' brpm' : ''),
      weight: m.weight || (transcript.match(/(\d{1,3}(?:\.\d+)?)\s*kg/i)?.[0] || ''),
      bcs: (transcript.match(/(\d(?:\.\d)?)\s*\/\s*9/)?.[0] || ''),
      mmCrt: /pink and moist/i.test(transcript) ? 'Pink, moist, CRT < 2 sec' : '',
      hydration: /hydration adequate|euhydrated/i.test(transcript) ? 'Adequate/euhydrated' : '',
      painScore: '',
      physicalExam: [
        'General: BAR, ambulatory.',
        /ears and eyes clear/i.test(transcript) ? 'EENT: Ears/eyes clear; no nasal discharge noted.' : '',
        /mild tartar/i.test(transcript) ? 'Oral: Mild tartar.' : '',
        /no murmur/i.test(transcript) ? 'CV: No murmur ausculted; pulses strong/synchronous.' : '',
        /lungs clear/i.test(transcript) ? 'Resp: Eupneic; lungs clear bilaterally.' : '',
        /abdomen mildly tense/i.test(transcript) ? 'Abd: Mildly tense on cranial palpation; no mass palpated; no overt pain reported.' : '',
        'MSK/Neuro: No lameness noted; neurologically appropriate.',
        'Skin/LN: No peripheral lymphadenopathy; skin/coat unremarkable.',
      ].filter(Boolean).join('\n'),
      diagnostics: 'None documented (in-house diagnostics not recorded).',
    },
    assessment: [
      {
        problem: /vomit/i.test(complaint + ' ' + transcript) ? 'Acute vomiting' : (m.reason || 'Presenting problem'),
        differentials: /gastroenteritis/i.test(transcript) ? 'Dietary indiscretion, mild gastroenteritis; consider pancreatitis, foreign body' : '',
        rationale: 'Based on history and exam findings documented in visit notes/transcript. (Demo-generated note - clinician review required.)',
      },
    ],
    plan: [
      {
        problem: /vomit/i.test(complaint + ' ' + transcript) ? 'Acute vomiting' : (m.reason || 'Presenting problem'),
        diagnostics: 'Monitor at home; consider fecal/PCV-TS/CBC-chem/abdominal imaging if worsening or not improving.',
        treatments: /cerenia injection/i.test(transcript) ? 'Cerenia injection administered in clinic (per transcript).' : '',
        medications: /cerenia 24/i.test(transcript)
          ? 'Cerenia (maropitant) 24 mg tablets - Give 1 tablet PO q24h x 4 days as directed.'
          : '',
        clientEducation: /bland diet/i.test(transcript)
          ? 'Feed bland diet (boiled chicken and rice) for 3 days, then gradually transition back to normal diet. No treats.'
          : 'Discussed home care, monitoring, and return precautions.',
        followUp: /recheck/i.test(transcript)
          ? 'Recheck in 3-5 days if not improving. Go to ER for persistent vomiting, lethargy, bloody diarrhea, or worsening abdominal pain.'
          : 'Recheck if not improving; ER for worsening signs.',
      },
    ],
    clientCommunication: 'Assessment and plan discussed with owner; owner agreed to plan and discharge instructions (per transcript). DEMO NOTE - verify all details before AVImark entry.',
    followUpSummary: 'Recheck in 3-5 days if not improving; ER for worsening vomiting/lethargy/bloody diarrhea/abdominal pain.',
  };
  return {
    transcript: transcript || `[Demo transcript not provided for ${name}.]`,
    soap,
    modelUsed: 'demo-local (no Gemini API key)',
    rawText: JSON.stringify({ transcript, soap }),
  };
}


function sectionInstruction(section: SoapSectionKey): string {
  const map: Record<SoapSectionKey, string> = {
    subjective: `Regenerate ONLY the "subjective" section (chiefComplaint, history, medications, allergies, diet, environment). Keep it grounded in the source.`,
    objective: `Regenerate ONLY the "objective" section (attitude, temperature, heartRate, respiratoryRate, weight, bcs, mmCrt, hydration, painScore, physicalExam, diagnostics). Do NOT invent vitals/findings not supported by the source; leave unknown fields as empty string.`,
    assessment: `Regenerate ONLY the "assessment" section (array of {problem, differentials, rationale}). Base on evidence in the source; do not invent diagnoses. Flag uncertainty in rationale when appropriate.`,
    plan: `Regenerate ONLY the "plan" section (array of {problem, diagnostics, treatments, medications, clientEducation, followUp}) plus clientCommunication and followUpSummary. Do NOT invent medications/doses/treatments not supported by the source; flag missing/uncertain items for veterinary review.`,
  };
  return map[section];
}

function buildSectionPrompt(meta: VisitMeta, transcript: string, notes: string, hasAudio: boolean, section: SoapSectionKey, existingSoap: SoapNote): string {
  const metaBlock = [
    `Patient: ${meta.patientName || '(not provided)'}`,
    `AVImark Patient ID: ${meta.avimarkPatientId || '(not provided)'}`,
    `Species: ${meta.species || '(not provided)'}`,
    `Owner: ${meta.ownerName || '(not provided)'}`,
    `Visit date: ${meta.visitDate || '(not provided)'} ${meta.visitTime || ''}`.trim(),
    `Reason for visit: ${meta.reason || '(not provided)'}`,
  ].join('\n');
  const sourceInstruction = hasAudio
    ? 'You are given an audio recording of a small-animal veterinary client visit (and/or transcript/notes). Use only what is supported by the source.'
    : 'You are given transcript/notes from a small-animal veterinary client visit. Use only what is supported by the source.';
  const existing = JSON.stringify(existingSoap);
  return `You are an expert small-animal veterinary medical scribe. ${sourceInstruction}

INTAKE CONTEXT:
${metaBlock}

TASK:
${sectionInstruction(section)}

CRITICAL RULES:
- Do NOT invent clinical findings, vital signs, diagnoses, medications, dosages, or treatment recommendations not supported by the recording/notes.
- If information is missing or uncertain, use an empty string "" and/or explicitly flag uncertainty for veterinary review. Do NOT use "Not documented"/"N/A" placeholders.
- Preserve clinical accuracy and be concise.

Return ONLY valid JSON (no markdown) with this exact shape:
{
  "transcript": "string (clean transcript/notes; you may keep/clean existing)",
  "soap": <the FULL soap object with the SAME schema as before, containing ALL sections>,
  "sectionUpdated": "${section}"
}
The "soap" MUST include all four sections (subjective, objective, assessment, plan) plus clientCommunication and followUpSummary. Copy the EXISTING SOAP below for sections you are NOT regenerating, and replace ONLY the regenerated section (${section}) with improved content. For "plan" regeneration you may also update clientCommunication/followUpSummary if supported by source.

EXISTING SOAP (preserve untouched sections exactly unless regenerating them):
${existing}

${transcript ? `TRANSCRIPT (from recording):\n${transcript}` : ''}
${notes ? `ADDITIONAL CLINICAL NOTES (staff-entered):\n${notes}` : ''}
`;
}

export async function generateSoapWithGemini(args: GeminiGenerateArgs): Promise<GeminiGenerateResult> {
  if (args.section) return generateSoapSectionWithGemini(args);

  const apiKey = (args.apiKey || process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    // Demo-friendly fallback: generate a local sample SOAP when there is no API key.
    return generateSoapDemoFallback(args);
  }
  const model = getModel(args.model);
  const hasAudio = Boolean(args.audioPath && fs.existsSync(args.audioPath));
  const transcript = (args.transcript || '').trim();
  const notes = (args.notes || '').trim();

  if (!hasAudio && !transcript && !notes) {
    throw new Error('Provide a visit recording or notes to generate SOAP notes.');
  }

  let usedAudio = hasAudio;
  // (prompt built after we decide whether audio is usable)
  const parts: any[] = [];
  if (hasAudio && args.audioPath) {
    const mimeType = args.audioMimeType || guessMimeFromPath(args.audioPath);
    if (!isSupportedAudioMime(mimeType) && transcript) {
      // Some browsers produce odd containers; fall back to transcript if available.
      usedAudio = false;
    }
    if (usedAudio) {
      const audio = prepareAudio(args.audioPath, mimeType);
      parts.push({ inline_data: { mime_type: audio.mimeType, data: audio.data } });
      parts.push({ text: 'AUDIO RECORDING IS ATTACHED ABOVE. Transcribe it and produce the SOAP JSON.' });
    }
  }

  // If we couldn't/shouldn't use audio, ensure we have transcript text.
  if (!usedAudio && !transcript) {
    throw new Error('The attached audio format could not be sent to Gemini. Please use "Use sample transcript" or paste a transcript, then generate.');
  }

  const prompt = buildPrompt(args.meta, transcript, notes, usedAudio);
  parts.unshift({ text: prompt });

  const body = {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature: 0.2,
      topP: 0.9,
      maxOutputTokens: 8192,
      responseMimeType: 'application/json',
    },
  };

  let data: any;
  try {
    data = await callGemini(apiKey, model, body);
  } catch (err: any) {
    // Fallback: some models/endpoints may reject responseMimeType; retry without it.
    const msg = String(err?.message || '');
    if (msg.toLowerCase().includes('responsemimetype') || msg.toLowerCase().includes('unknown name')) {
      const fallbackBody = {
        contents: body.contents,
        generationConfig: { temperature: 0.2, topP: 0.9, maxOutputTokens: 8192 },
      };
      data = await callGemini(apiKey, model, fallbackBody);
    } else {
      throw err;
    }
  }

  const rawText = pickText(data);
  if (!rawText) {
    const finish = data?.candidates?.[0]?.finishReason;
    throw new Error(`Gemini returned no text${finish ? ` (finishReason: ${finish})` : ''}. Try again or use a shorter recording.`);
  }

  let parsed: any;
  try {
    parsed = extractJson(rawText);
  } catch (e: any) {
    // One repair attempt: ask model to convert to valid JSON (text-only, cheap)
    const repair = await callGemini(apiKey, model, {
      contents: [
        {
          role: 'user',
          parts: [
            {
              text:
                'Convert the following into VALID JSON matching the schema { "transcript": string, "soap": { ... } }. Return ONLY JSON.\n\n' +
                rawText,
            },
          ],
        },
      ],
      generationConfig: { temperature: 0, responseMimeType: 'application/json', maxOutputTokens: 8192 },
    });
    const repairedText = pickText(repair);
    parsed = extractJson(repairedText);
  }

  const transcriptOut = str(parsed?.transcript) || transcript || '';
  const soap = normalizeSoap(parsed);
  return { transcript: transcriptOut, soap, modelUsed: model, rawText };
}

export async function transcribeAudioWithGemini(args: {
  apiKey: string;
  model: string;
  audioPath?: string | null;
  audioMimeType?: string | null;
}): Promise<string> {
  const apiKey = (args.apiKey || process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('Gemini API key is not configured. Set GEMINI_API_KEY in .env to transcribe audio.');
  }
  if (!args.audioPath || !fs.existsSync(args.audioPath)) {
    throw new Error('No saved recording found. Record or upload audio first.');
  }
  const mimeType = args.audioMimeType || guessMimeFromPath(args.audioPath);
  if (!isSupportedAudioMime(mimeType)) {
    throw new Error(`Unsupported audio format (${mimeType}). Upload a WebM, WAV, MP3, M4A, OGG, or FLAC file.`);
  }
  const model = getModel(args.model);
  const audio = prepareAudio(args.audioPath, mimeType);
  const body = {
    contents: [{
      role: 'user',
      parts: [
        { inline_data: { mime_type: audio.mimeType, data: audio.data } },
        {
          text:
            'Transcribe this small-animal veterinary visit audio faithfully, with speaker labels such as "Dr:" and "Owner:" when you can tell who is speaking. ' +
            'Return ONLY the transcript text, with no commentary, headings, or JSON.',
        },
      ],
    }],
    generationConfig: { temperature: 0.1, maxOutputTokens: 8192 },
  };
  const data = await callGemini(apiKey, model, body);
  const text = pickText(data);
  if (!text) {
    const finish = data?.candidates?.[0]?.finishReason;
    throw new Error(`Gemini returned no transcript${finish ? ` (finishReason: ${finish})` : ''}. Try a shorter or clearer recording.`);
  }
  return text;
}

function guessMimeFromPath(p: string): string {
  const ext = path.extname(p).toLowerCase();
  switch (ext) {
    case '.webm': return 'audio/webm';
    case '.mp3': return 'audio/mpeg';
    case '.wav': return 'audio/wav';
    case '.m4a': return 'audio/mp4';
    case '.mp4': return 'audio/mp4';
    case '.ogg': return 'audio/ogg';
    default: return 'audio/webm';
  }
}


async function generateSoapSectionWithGemini(args: GeminiGenerateArgs): Promise<GeminiGenerateResult> {
  const section = args.section!;
  const apiKey = (args.apiKey || '').trim();
  const model = getModel(args.model);
  const transcript = (args.transcript || '').trim();
  const notes = (args.notes || '').trim();
  const hasAudio = Boolean(args.audioPath && fs.existsSync(args.audioPath));
  const existingSoap = args.existingSoap ? mergeSoapLocal(structuredClone(EMPTY_SOAP), args.existingSoap) : structuredClone(EMPTY_SOAP);

  if (!apiKey) {
    // demo/local fallback: only touch requested section lightly
    const demo = await generateSoapDemoFallback({ model, audioPath: args.audioPath, audioMimeType: args.audioMimeType, transcript: [transcript, notes].filter(Boolean).join('\n'), meta: args.meta });
    const merged = mergeSoapLocal(structuredClone(existingSoap), pickSectionFromSoap(demo.soap, section));
    return { transcript: demo.transcript || transcript, soap: merged, modelUsed: 'demo-local-sample', rawText: JSON.stringify({ demo: true, section }) };
  }
  if (!hasAudio && !transcript && !notes) {
    throw new Error('Add a recording or notes before generating a SOAP section.');
  }

  const parts: any[] = [];
  parts.push({ text: buildSectionPrompt(args.meta, transcript, notes, hasAudio, section, existingSoap) });
  if (hasAudio && args.audioPath) {
    const audio = prepareAudio(args.audioPath, args.audioMimeType);
    parts.push({ inlineData: { mimeType: audio.mimeType, data: audio.data } });
  } else {
    parts.push({ text: `TRANSCRIPT/NOTES:\n${[transcript, notes ? `ADDITIONAL CLINICAL NOTES:\n${notes}` : ''].filter(Boolean).join('\n\n')}` });
  }

  const body = {
    contents: [{ role: 'user', parts }],
    generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
  };
  const data = await callGemini(apiKey, model, body);
  const rawText = pickText(data);
  if (!rawText) throw new Error('Gemini returned an empty response.');
  let parsed: any;
  try { parsed = extractJson(rawText); } catch (err: any) { throw new Error('Gemini returned an unreadable response for the section. Try again.'); }
  const candidateSoap = normalizeSoap(parsed);
  // Only apply the requested section (and related comm/followup for plan) to preserve manual edits elsewhere
  const merged = mergeSoapLocal(structuredClone(existingSoap), pickSectionFromSoap(candidateSoap, section));
  return { transcript: typeof parsed?.transcript === 'string' && parsed.transcript.trim() ? parsed.transcript.trim() : transcript, soap: merged, modelUsed: model, rawText };
}

function pickSectionFromSoap(soap: SoapNote, section: SoapSectionKey): Partial<SoapNote> {
  if (section === 'subjective') return { subjective: soap.subjective };
  if (section === 'objective') return { objective: soap.objective };
  if (section === 'assessment') return { assessment: soap.assessment };
  return { plan: soap.plan, clientCommunication: soap.clientCommunication, followUpSummary: soap.followUpSummary };
}

function mergeSoapLocal(current: SoapNote, patch: Partial<SoapNote>): SoapNote {
  return {
    subjective: { ...current.subjective, ...(patch.subjective || {}) },
    objective: { ...current.objective, ...(patch.objective || {}) },
    assessment: Array.isArray(patch.assessment) ? patch.assessment : current.assessment,
    plan: Array.isArray(patch.plan) ? patch.plan : current.plan,
    clientCommunication: patch.clientCommunication ?? current.clientCommunication,
    followUpSummary: patch.followUpSummary ?? current.followUpSummary,
  };
}

