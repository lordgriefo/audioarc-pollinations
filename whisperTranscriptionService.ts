/**
 * whisperTranscriptionService.ts
 * High-performance audio transcription for AudioArc.
 * Supports:
 *  1. In-browser local Whisper via Transformers.js (ONNX / WebAssembly / WebGPU) — 100% free, zero API keys
 *  2. Cloud Whisper via Pollinations / Groq / OpenAI compatible endpoints (/v1/audio/transcriptions)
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

/**
 * Decodes any audio file (MP3, WAV, OGG, M4A, FLAC, WebM) into 16kHz mono Float32Array
 * using the browser's native Web Audio API OfflineAudioContext.
 */
export async function decodeAudioTo16kHzMono(
  audioBlob: Blob | File,
  onProgress?: (msg: string) => void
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

  onProgress?.(`Resampling audio to 16kHz mono (${duration.toFixed(1)}s)...`);
  const targetSampleRate = 16000;
  const targetLength = Math.max(1, Math.ceil(duration * targetSampleRate));
  const offlineCtx = new OfflineAudioContext(1, targetLength, targetSampleRate);

  const source = offlineCtx.createBufferSource();
  source.buffer = decoded;
  source.connect(offlineCtx.destination);
  source.start(0);

  const rendered = await offlineCtx.startRendering();
  const pcm16k = rendered.getChannelData(0);

  return { pcm16k, duration };
}

/**
 * Formats Whisper chunks into standard timestamped LRC lines: [MM:SS.xx] Lyric line
 */
export function formatChunksToLrc(chunks: WhisperChunk[]): string {
  if (!chunks || chunks.length === 0) return '';

  return chunks
    .map(c => {
      const cleanText = (c.text || '').trim();
      if (!cleanText) return '';
      const start = c.timestamp[0] ?? 0;
      const m = Math.floor(start / 60);
      const s = Math.floor(start % 60);
      const cs = Math.floor((start % 1) * 100);
      const tag = `[${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}]`;
      return `${tag} ${cleanText}`;
    })
    .filter(Boolean)
    .join('\n');
}

/**
 * Transcribes audio entirely inside the browser using Transformers.js (ONNX/WASM).
 * Default model: Xenova/whisper-tiny.en (~39MB) or Xenova/whisper-base (~74MB)
 */
export async function transcribeInBrowserWhisper(
  audioBlob: Blob | File,
  options: {
    modelId?: string; // 'Xenova/whisper-tiny.en' | 'Xenova/whisper-tiny' | 'Xenova/whisper-base'
    language?: string;
  } = {},
  onProgress?: (p: TranscriptionProgress) => void
): Promise<TranscriptionResult> {
  const modelId = options.modelId || 'Xenova/whisper-tiny.en';

  onProgress?.({
    status: 'decoding_audio',
    progress: 10,
    message: 'Decoding & resampling audio to 16kHz mono...'
  });

  const { pcm16k, duration } = await decodeAudioTo16kHzMono(audioBlob, msg => {
    onProgress?.({ status: 'decoding_audio', progress: 15, message: msg });
  });

  onProgress?.({
    status: 'loading_model',
    progress: 20,
    message: `Initializing local Whisper AI (${modelId.split('/')[1] || modelId})...`
  });

  // Dynamically import Transformers.js from CDN to guarantee zero bundler issues with ONNX WASM
  const transformers: any = await (new Function('return import("https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2")')());
  const { pipeline, env } = transformers;
  
  // Configure Transformers.js to use browser caching
  env.allowLocalModels = false;
  env.useBrowserCache = true;

  const transcriber = await pipeline('automatic-speech-recognition', modelId, {
    progress_callback: (item: any) => {
      if (item.status === 'progress' && typeof item.progress === 'number') {
        const pct = Math.round(20 + item.progress * 0.4);
        onProgress?.({
          status: 'loading_model',
          progress: Math.min(60, pct),
          message: `Downloading Whisper model (${item.file || ''}): ${Math.round(item.progress)}%`
        });
      } else if (item.status === 'done') {
        onProgress?.({
          status: 'loading_model',
          progress: 60,
          message: `Model ready: ${item.file || ''}`
        });
      }
    }
  });

  onProgress?.({
    status: 'transcribing',
    progress: 65,
    message: 'Transcribing speech & extracting lyrics with timestamps...'
  });

  const pipelineOptions: any = {
    return_timestamps: true,
    chunk_length_s: 30,
    stride_length_s: 5,
  };

  if (options.language && options.language !== 'auto') {
    pipelineOptions.language = options.language;
  }

  const rawResult = await transcriber(pcm16k, pipelineOptions);

  onProgress?.({
    status: 'transcribing',
    progress: 95,
    message: 'Formatting timestamped lyrics (.lrc)...'
  });

  const rawChunks = Array.isArray(rawResult?.chunks) ? rawResult.chunks : [];
  const chunks: WhisperChunk[] = rawChunks.map((c: any) => ({
    text: String(c.text || '').trim(),
    timestamp: [
      Array.isArray(c.timestamp) ? c.timestamp[0] ?? 0 : 0,
      Array.isArray(c.timestamp) ? c.timestamp[1] ?? null : null
    ]
  }));

  const fullText = (rawResult?.text || '').trim();
  const lrc = formatChunksToLrc(chunks) || fullText;

  onProgress?.({
    status: 'completed',
    progress: 100,
    message: 'Transcription completed successfully!'
  });

  return {
    text: fullText,
    lrc,
    chunks,
    durationSeconds: duration
  };
}

/**
 * Transcribes audio via Pollinations, Groq, or OpenAI compatible /v1/audio/transcriptions endpoint.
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
  const model = options.model || 'openai/whisper-large-v3-turbo';

  onProgress?.({
    status: 'transcribing',
    progress: 25,
    message: `Sending audio to cloud Whisper (${model})...`
  });

  const formData = new FormData();
  if (audioFile instanceof File) {
    formData.append('file', audioFile, audioFile.name);
  } else {
    formData.append('file', audioFile, 'audio.mp3');
  }
  formData.append('model', model);
  formData.append('response_format', 'verbose_json');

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

  const json = await response.json();
  const fullText = (json.text || '').trim();

  // Parse segments if returned
  let chunks: WhisperChunk[] = [];
  if (Array.isArray(json.segments)) {
    chunks = json.segments.map((s: any) => ({
      text: String(s.text || '').trim(),
      timestamp: [Number(s.start || 0), Number(s.end || 0)]
    }));
  }

  const lrc = formatChunksToLrc(chunks) || fullText;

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
