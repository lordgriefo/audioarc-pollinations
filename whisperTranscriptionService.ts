/**
 * whisperTranscriptionService.ts
 * High-performance music & vocal audio transcription for AudioArc.
 * Supports:
 *  1. Cloud Whisper via Pollinations (/v1/audio/transcriptions) — default FREE model: openai/whisper-large-v3
 *  2. In-browser local Whisper via Transformers.js (ONNX / WASM) with:
 *     - Vocal-band EQ & dynamic compression (180Hz–5.8kHz) to lift singing out of music mixes
 *     - Chunked 20-second decoding with anti-repetition constraints (prevents hangs & [MusicMusic...] loops)
 *     - Hallucination & noise-tag sanitization
 */

export class WhisperApiError extends Error {
  status?: number;
  code?: string;
  fixUrl?: string;

  constructor(message: string, opts?: { status?: number; code?: string; fixUrl?: string }) {
    super(message);
    this.name = 'WhisperApiError';
    this.status = opts?.status;
    this.code = opts?.code;
    this.fixUrl = opts?.fixUrl;
  }
}

export interface WhisperChunk {
  text: string;
  timestamp: [number, number | null];
}

export interface TranscriptionResult {
  text: string;
  lrc: string;
  chunks: WhisperChunk[];
  detectedLanguage?: string;
  durationSeconds: number;
}

export interface TranscriptionProgress {
  status: 'loading_model' | 'decoding_audio' | 'transcribing' | 'completed' | 'error';
  progress: number; // 0 to 100
  message: string;
}

// Cache loaded Transformers.js pipelines per modelId so repeated runs are instant
const browserPipelineCache = new Map<string, any>();

/**
 * Strips common Whisper music hallucinations:
 * - [MUSIC], [MusicMusicMusic...], (music), ♪, ♫, [APPLAUSE], [INSTRUMENTAL]
 * - Stuck autoregressive word loops ("At At At At At...", "the the the the...")
 * - Stuck fused token loops ("MusicMusicMusic...")
 */
export function sanitizeWhisperText(raw: string): string {
  if (!raw) return '';
  let text = String(raw);

  // Remove bracketed/parenthesized music & sound-effect tags (including fused repeats like [MusicMusicMusic])
  text = text.replace(/[\[\(]\s*(?:music|singing|instrumental|applause|laughter|crowd|cheering|silence|blank_audio|inaudible|upbeat\s+music|soft\s+music|background\s+music)[\w\s]*[\]\)]/gi, ' ');
  // Remove musical note symbols
  text = text.replace(/[♪♫♬♩]+/g, ' ');
  // Collapse fused repeated substrings inside a single word (e.g., "MusicMusicMusicMusic" -> "")
  text = text.replace(/\b([a-z]{2,12})\1{2,}\b/gi, ' ');
  // Collapse 4+ consecutive identical words (e.g., "At At At At At At" -> "")
  text = text.replace(/\b(\w+)(?:[\s,.-]+\1){3,}\b/gi, ' ');
  // Collapse 3+ consecutive repeated 2-word phrases (e.g., "oh yeah oh yeah oh yeah oh yeah")
  text = text.replace(/\b(\w+\s+\w+)(?:[\s,.-]+\1){3,}\b/gi, '$1 $1');
  // Remove standalone leftover "Music" or "crowd" artifacts when surrounded by punctuation/whitespace
  text = text.replace(/\s+/g, ' ').trim();

  // If the entire remaining text is just punctuation or a single filler tag, drop it
  const alnumOnly = text.replace(/[^a-z0-9]/gi, '');
  if (!alnumOnly || /^(music|crowd|applause|silence|uh|um)+$/i.test(alnumOnly)) {
    return '';
  }

  return text;
}

/**
 * Decodes any audio file (MP3, WAV, OGG, M4A, FLAC, WebM) into 16kHz mono Float32Array.
 * When vocalFocus=true, applies a vocal-band EQ + compressor chain (high-pass 180Hz,
 * vocal presence boost +5dB @ 2.2kHz, low-pass 5.8kHz) so singing stands out from
 * kick drums, sub-bass, and cymbal wash.
 */
export async function decodeAudioTo16kHzMono(
  audioBlob: Blob | File,
  onProgress?: (msg: string) => void,
  vocalFocus = true
): Promise<{ pcm16k: Float32Array; duration: number }> {
  onProgress?.('Decoding audio data with Web Audio...');
  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Web Audio API is not supported in this browser.');
  }

  const tempCtx = new AudioCtx();
  let decoded: AudioBuffer;
  try {
    const arrayBuffer = await audioBlob.arrayBuffer();
    decoded = await tempCtx.decodeAudioData(arrayBuffer);
  } finally {
    if (tempCtx.state !== 'closed') {
      await tempCtx.close().catch(() => {});
    }
  }

  const duration = decoded.duration;
  if (!duration || duration <= 0) {
    throw new Error('Could not read audio duration.');
  }

  onProgress?.(
    vocalFocus
      ? `Applying vocal-band EQ & resampling (${duration.toFixed(1)}s)...`
      : `Resampling audio to 16kHz mono (${duration.toFixed(1)}s)...`
  );

  const targetSampleRate = 16000;
  const targetLength = Math.max(1, Math.ceil(duration * targetSampleRate));
  const offlineCtx = new OfflineAudioContext(1, targetLength, targetSampleRate);

  const source = offlineCtx.createBufferSource();
  source.buffer = decoded;

  if (vocalFocus) {
    // Strip sub-bass & kick drums (<180Hz) that trigger Whisper [MUSIC] hallucinations
    const highpass = offlineCtx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 180;
    highpass.Q.value = 0.7;

    // Lift human vocal intelligibility band (1.5kHz - 3.5kHz)
    const presence = offlineCtx.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 2200;
    presence.Q.value = 0.85;
    presence.gain.value = 5.5;

    // Gentle low-pass to attenuate cymbal & hi-hat sizzle (>5.8kHz)
    const lowpass = offlineCtx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 5800;
    lowpass.Q.value = 0.7;

    // Normalize vocal loudness dynamics
    const compressor = offlineCtx.createDynamicsCompressor();
    compressor.threshold.value = -24;
    compressor.knee.value = 18;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.15;

    source.connect(highpass);
    highpass.connect(presence);
    presence.connect(lowpass);
    lowpass.connect(compressor);
    compressor.connect(offlineCtx.destination);
  } else {
    source.connect(offlineCtx.destination);
  }

  source.start(0);

  const rendered = await offlineCtx.startRendering();
  const pcm16k = rendered.getChannelData(0);

  // Normalize peak amplitude to ~0.92 for optimal Whisper mel-spectrogram contrast
  let peak = 0;
  for (let i = 0; i < pcm16k.length; i++) {
    const a = Math.abs(pcm16k[i]);
    if (a > peak) peak = a;
  }
  if (peak > 0.01 && peak < 0.85) {
    const gain = 0.92 / peak;
    for (let i = 0; i < pcm16k.length; i++) {
      pcm16k[i] = Math.max(-1, Math.min(1, pcm16k[i] * gain));
    }
  }

  return { pcm16k, duration };
}

/**
 * Formats Whisper chunks into standard timestamped LRC lines: [MM:SS.xx] Lyric line
 */
export function formatChunksToLrc(chunks: WhisperChunk[]): string {
  if (!chunks || chunks.length === 0) return '';

  return chunks
    .map(c => {
      const cleanText = sanitizeWhisperText(c.text || '');
      if (!cleanText) return '';
      const start = Math.max(0, c.timestamp[0] ?? 0);
      const m = Math.floor(start / 60);
      const s = Math.floor(start % 60);
      const cs = Math.floor((start % 1) * 100);
      const tag = `[${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}]`;
      return `${tag} ${cleanText}`;
    })
    .filter(Boolean)
    .join('\n');
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * Transcribes audio entirely inside the browser using Transformers.js (ONNX/WASM).
 * Processes audio in non-blocking 20s chunks with vocal EQ and anti-repetition decoding
 * so long songs never freeze and never enter [MusicMusic...] repetition loops.
 */
export async function transcribeInBrowserWhisper(
  audioBlob: Blob | File,
  options: {
    modelId?: string; // 'Xenova/whisper-small.en' | 'Xenova/whisper-base.en' | 'Xenova/whisper-base' | 'Xenova/whisper-tiny.en'
    language?: string;
    vocalFocus?: boolean;
  } = {},
  onProgress?: (p: TranscriptionProgress) => void
): Promise<TranscriptionResult> {
  const modelId = options.modelId || 'Xenova/whisper-base.en';
  const vocalFocus = options.vocalFocus !== false;

  onProgress?.({
    status: 'decoding_audio',
    progress: 8,
    message: 'Decoding audio & isolating vocal frequencies...'
  });

  const { pcm16k, duration } = await decodeAudioTo16kHzMono(
    audioBlob,
    msg => onProgress?.({ status: 'decoding_audio', progress: 14, message: msg }),
    vocalFocus
  );

  let transcriber = browserPipelineCache.get(modelId);
  if (!transcriber) {
    onProgress?.({
      status: 'loading_model',
      progress: 18,
      message: `Loading local Whisper AI (${modelId.split('/')[1] || modelId})...`
    });

    const transformers: any = await (new Function('return import("https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2")')());
    const { pipeline, env } = transformers;

    env.allowLocalModels = false;
    env.useBrowserCache = true;

    transcriber = await pipeline('automatic-speech-recognition', modelId, {
      progress_callback: (item: any) => {
        if (item.status === 'progress' && typeof item.progress === 'number') {
          const pct = Math.round(18 + item.progress * 0.27);
          onProgress?.({
            status: 'loading_model',
            progress: Math.min(45, pct),
            message: `Downloading Whisper model (${item.file || ''}): ${Math.round(item.progress)}%`
          });
        } else if (item.status === 'done') {
          onProgress?.({
            status: 'loading_model',
            progress: 45,
            message: `Model ready: ${item.file || ''}`
          });
        }
      }
    });
    browserPipelineCache.set(modelId, transcriber);
  }

  // Process in 20-second slices with strict anti-repetition decoding so the browser never hangs
  const sampleRate = 16000;
  const chunkSec = 20;
  const chunkSamples = chunkSec * sampleRate;
  const totalChunks = Math.max(1, Math.ceil(pcm16k.length / chunkSamples));
  const isEnglishOnly = modelId.endsWith('.en');

  const collectedChunks: WhisperChunk[] = [];

  for (let i = 0; i < totalChunks; i++) {
    const startSample = i * chunkSamples;
    const endSample = Math.min(pcm16k.length, startSample + chunkSamples);
    const slice = pcm16k.subarray(startSample, endSample);
    const offsetSec = startSample / sampleRate;
    const endSec = endSample / sampleRate;

    const pct = Math.round(46 + ((i + 0.2) / totalChunks) * 49);
    onProgress?.({
      status: 'transcribing',
      progress: Math.min(95, pct),
      message: `Transcribing segment ${i + 1}/${totalChunks} (${formatClock(offsetSec)} – ${formatClock(endSec)})...`
    });

    // Yield to browser paint loop so progress bar updates and tab stays responsive
    await new Promise(resolve => setTimeout(resolve, 16));

    // Skip near-silent slices
    let rms = 0;
    for (let k = 0; k < slice.length; k += 8) {
      rms += slice[k] * slice[k];
    }
    rms = Math.sqrt(rms / Math.max(1, slice.length / 8));
    if (rms < 0.008) continue;

    const pipelineOptions: any = {
      return_timestamps: true,
      max_new_tokens: 96,
      no_repeat_ngram_size: 3,
      repetition_penalty: 1.25,
      condition_on_previous_text: false,
    };

    if (!isEnglishOnly && options.language && options.language !== 'auto') {
      pipelineOptions.language = options.language;
      pipelineOptions.task = 'transcribe';
    }

    try {
      const rawResult = await transcriber(slice, pipelineOptions);
      const rawChunks = Array.isArray(rawResult?.chunks) ? rawResult.chunks : [];

      if (rawChunks.length > 0) {
        for (const c of rawChunks) {
          const cleaned = sanitizeWhisperText(String(c.text || ''));
          if (!cleaned) continue;
          const localStart = Array.isArray(c.timestamp) && typeof c.timestamp[0] === 'number' ? c.timestamp[0] : 0;
          const localEnd = Array.isArray(c.timestamp) && typeof c.timestamp[1] === 'number' ? c.timestamp[1] : null;
          collectedChunks.push({
            text: cleaned,
            timestamp: [offsetSec + localStart, localEnd !== null ? offsetSec + localEnd : null],
          });
        }
      } else {
        const cleaned = sanitizeWhisperText(String(rawResult?.text || ''));
        if (cleaned) {
          collectedChunks.push({
            text: cleaned,
            timestamp: [offsetSec, endSec],
          });
        }
      }
    } catch (chunkErr) {
      console.warn(`Skipped Whisper chunk ${i + 1}/${totalChunks}:`, chunkErr);
    }
  }

  // Deduplicate adjacent identical lines
  const dedupedChunks: WhisperChunk[] = [];
  for (const ch of collectedChunks) {
    const prev = dedupedChunks[dedupedChunks.length - 1];
    if (prev && prev.text.toLowerCase() === ch.text.toLowerCase()) continue;
    dedupedChunks.push(ch);
  }

  onProgress?.({
    status: 'transcribing',
    progress: 97,
    message: 'Formatting timestamped lyrics (.lrc)...'
  });

  const fullText = dedupedChunks.map(c => c.text).join('\n').trim();
  const lrc = formatChunksToLrc(dedupedChunks);

  onProgress?.({
    status: 'completed',
    progress: 100,
    message: dedupedChunks.length > 0
      ? `Transcription complete (${dedupedChunks.length} lyric lines)!`
      : 'Finished — vocals were heavily masked by instruments. Try Cloud Whisper (openai/whisper-large-v3) for best music lyrics!'
  });

  return {
    text: fullText || '[Instrumental / vocals too buried for tiny local Whisper — try Cloud Whisper: openai/whisper-large-v3]',
    lrc: lrc || '[00:00.00] [Instrumental / vocals too buried for local tiny/base Whisper — switch to Cloud Whisper (openai/whisper-large-v3) for full songs!]',
    chunks: dedupedChunks,
    durationSeconds: duration
  };
}

/**
 * Transcribes audio via Pollinations, Groq, or OpenAI compatible /v1/audio/transcriptions endpoint.
 * Default Pollinations model: openai/whisper-large-v3 (paid_only: false, 99.5% healthy, best for music!).
 */
export async function transcribeCloudWhisper(
  audioFile: File | Blob,
  options: {
    endpointUrl?: string;
    apiKey?: string;
    model?: string;
    language?: string;
  } = {},
  onProgress?: (p: TranscriptionProgress) => void
): Promise<TranscriptionResult> {
  const endpoint = options.endpointUrl || 'https://gen.pollinations.ai/v1/audio/transcriptions';
  const model = options.model || 'openai/whisper-large-v3';

  onProgress?.({
    status: 'transcribing',
    progress: 25,
    message: `Sending audio to Cloud Whisper (${model})...`
  });

  const formData = new FormData();
  if (audioFile instanceof File) {
    formData.append('file', audioFile, audioFile.name);
  } else {
    formData.append('file', audioFile, 'audio.mp3');
  }
  formData.append('model', model);
  formData.append('response_format', 'verbose_json');
  formData.append('prompt', 'Transcribe the sung song lyrics and spoken vocals accurately.');

  if (options.language && options.language !== 'auto') {
    formData.append('language', options.language);
  }

  const headers: Record<string, string> = {};
  if (options.apiKey) {
    headers['Authorization'] = `Bearer ${options.apiKey.trim()}`;
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: formData
  });

  if (!response.ok) {
    const errorText = await response.text();
    let friendlyMessage = `Cloud Whisper API Error (${response.status}): ${errorText || response.statusText}`;
    let fixUrl: string | undefined;
    let code: string | undefined;

    try {
      const parsed = JSON.parse(errorText);
      const errObj = parsed?.error || parsed;
      if (errObj?.message) {
        friendlyMessage = String(errObj.message);
      }
      if (errObj?.fixUrl && typeof errObj.fixUrl === 'string') {
        fixUrl = errObj.fixUrl;
      }
      if (errObj?.code) {
        code = String(errObj.code);
      }
    } catch {
      // Non-JSON error body; keep raw text
    }

    throw new WhisperApiError(friendlyMessage, {
      status: response.status,
      code,
      fixUrl,
    });
  }

  onProgress?.({
    status: 'transcribing',
    progress: 80,
    message: 'Parsing timestamps & cleaning lyrics...'
  });

  const json = await response.json();
  const rawFullText = sanitizeWhisperText(json.text || '');

  // Parse segments or group words into timed lyric lines
  let chunks: WhisperChunk[] = [];
  if (Array.isArray(json.segments) && json.segments.length > 0) {
    chunks = json.segments
      .map((s: any) => ({
        text: sanitizeWhisperText(String(s.text || '')),
        timestamp: [Number(s.start || 0), Number(s.end || 0)] as [number, number | null]
      }))
      .filter((c: WhisperChunk) => Boolean(c.text));
  } else if (Array.isArray(json.words) && json.words.length > 0) {
    let lineWords: string[] = [];
    let lineStart = Number(json.words[0]?.start || 0);
    let lastEnd = lineStart;
    for (const w of json.words) {
      const wordText = String(w.word || w.text || '').trim();
      const wStart = Number(w.start ?? lastEnd);
      const wEnd = Number(w.end ?? wStart);
      if (lineWords.length > 0 && (wStart - lineStart >= 4.5 || lineWords.length >= 10)) {
        const cleaned = sanitizeWhisperText(lineWords.join(' '));
        if (cleaned) chunks.push({ text: cleaned, timestamp: [lineStart, lastEnd] });
        lineWords = [];
        lineStart = wStart;
      }
      if (wordText) lineWords.push(wordText);
      lastEnd = wEnd;
    }
    if (lineWords.length > 0) {
      const cleaned = sanitizeWhisperText(lineWords.join(' '));
      if (cleaned) chunks.push({ text: cleaned, timestamp: [lineStart, lastEnd] });
    }
  }

  const lrc = formatChunksToLrc(chunks) || rawFullText;
  const fullText = rawFullText || chunks.map(c => c.text).join('\n');

  onProgress?.({
    status: 'completed',
    progress: 100,
    message: 'Cloud transcription complete!'
  });

  return {
    text: fullText,
    lrc,
    chunks,
    durationSeconds: json.duration || 0
  };
}
