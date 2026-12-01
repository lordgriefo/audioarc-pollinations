import React, { useState, useRef, useEffect } from 'react';
import { 
  X, Mic, Sparkles, Check, AlertCircle, 
  Loader2, Music, Copy, Download, Sliders, Globe, ShieldCheck, Zap, ExternalLink, Key
} from 'lucide-react';
import { 
  transcribeInBrowserWhisper, 
  transcribeCloudWhisper, 
  TranscriptionResult, 
  TranscriptionProgress,
  WhisperApiError
} from './whisperTranscriptionService';

interface WhisperTranscriptionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApplyLyrics: (lyricsText: string) => void;
  activeAudioFile?: File | null;
  activeAudioUrl?: string | null;
  activeAudioFileName?: string;
}

export const WhisperTranscriptionModal: React.FC<WhisperTranscriptionModalProps> = ({
  isOpen,
  onClose,
  onApplyLyrics,
  activeAudioFile,
  activeAudioUrl,
  activeAudioFileName,
}) => {
  const [sourceMode, setSourceMode] = useState<'current' | 'file'>('current');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [engine, setEngine] = useState<'browser' | 'cloud'>('cloud');
  const [browserModel, setBrowserModel] = useState<string>('Xenova/whisper-base.en');
  const [vocalFocus, setVocalFocus] = useState<boolean>(true);
  const [cloudEndpoint, setCloudEndpoint] = useState<string>('https://gen.pollinations.ai/v1/audio/transcriptions');
  const [cloudApiKey, setCloudApiKey] = useState<string>(() => {
    return localStorage.getItem('audioarc_pollinations_key') || localStorage.getItem('audioarc_whisper_key') || '';
  });
  const [cloudModel, setCloudModel] = useState<string>('openai/whisper-large-v3');
  const [outputFormat, setOutputFormat] = useState<'lrc' | 'plain'>('lrc');
  const [language, setLanguage] = useState<string>('en');

  const [isTranscribing, setIsTranscribing] = useState<boolean>(false);
  const [progressState, setProgressState] = useState<TranscriptionProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorFixUrl, setErrorFixUrl] = useState<string | null>(null);
  const [result, setResult] = useState<TranscriptionResult | null>(null);
  const [editedText, setEditedText] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);

  // Sync initial file if loaded in project
  useEffect(() => {
    if (activeAudioFile) {
      setSourceMode('current');
    } else {
      setSourceMode('file');
    }
  }, [activeAudioFile, activeAudioUrl]);

  // Refresh saved Pollinations / Whisper key whenever modal opens
  useEffect(() => {
    if (isOpen) {
      const latestKey =
        localStorage.getItem('audioarc_pollinations_key') ||
        localStorage.getItem('audioarc_whisper_key') ||
        '';
      if (latestKey && !cloudApiKey) {
        setCloudApiKey(latestKey);
      }
    }
  }, [isOpen]);

  // Save cloud key
  useEffect(() => {
    if (cloudApiKey) {
      localStorage.setItem('audioarc_whisper_key', cloudApiKey);
    }
  }, [cloudApiKey]);

  if (!isOpen) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setSelectedFile(file);
      setError(null);
    }
  };

  const getAudioSourceBlob = async (): Promise<Blob | File> => {
    if (sourceMode === 'current') {
      if (activeAudioFile) return activeAudioFile;
      if (activeAudioUrl) {
        const res = await fetch(activeAudioUrl);
        return await res.blob();
      }
      throw new Error('No audio file loaded in project. Please choose "Upload Audio File".');
    } else {
      if (!selectedFile) {
        throw new Error('Please select an audio file (MP3, WAV, M4A, OGG, WebM).');
      }
      return selectedFile;
    }
  };

  const handleStartTranscription = async (overrideEngine?: 'browser' | 'cloud') => {
    const activeEngine = overrideEngine || engine;
    try {
      setError(null);
      setErrorFixUrl(null);
      setResult(null);
      setIsTranscribing(true);
      setProgressState({
        status: 'decoding_audio',
        progress: 5,
        message: 'Preparing audio file...'
      });

      const audioBlob = await getAudioSourceBlob();

      let res: TranscriptionResult;
      if (activeEngine === 'browser') {
        res = await transcribeInBrowserWhisper(
          audioBlob,
          { modelId: browserModel, language, vocalFocus },
          (p) => setProgressState(p)
        );
      } else {
        res = await transcribeCloudWhisper(
          audioBlob,
          {
            endpointUrl: cloudEndpoint,
            apiKey: cloudApiKey,
            model: cloudModel,
            language
          },
          (p) => setProgressState(p)
        );
      }

      setResult(res);
      const initialText = outputFormat === 'lrc' ? res.lrc : res.text;
      setEditedText(initialText || res.text);
    } catch (err: any) {
      console.error('Transcription error:', err);
      setError(err?.message || 'Failed to transcribe audio. Please verify format and try again.');
      if (err instanceof WhisperApiError && err.fixUrl) {
        setErrorFixUrl(err.fixUrl);
      } else if (err?.fixUrl && typeof err.fixUrl === 'string') {
        setErrorFixUrl(err.fixUrl);
      }
    } finally {
      setIsTranscribing(false);
    }
  };

  const handleApply = () => {
    const textToApply = editedText.trim() || (outputFormat === 'lrc' ? result?.lrc : result?.text) || '';
    if (textToApply) {
      onApplyLyrics(textToApply);
      onClose();
    }
  };

  const handleCopy = () => {
    if (!editedText) return;
    navigator.clipboard.writeText(editedText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    if (!editedText) return;
    const blob = new Blob([editedText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = outputFormat === 'lrc' ? 'transcribed_lyrics.lrc' : 'transcribed_lyrics.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="bg-[#121216] border border-white/10 rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        
        {/* Header */}
        <div className="px-6 py-4 border-b border-white/10 flex justify-between items-center bg-white/[0.03]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
              <Mic size={18} />
            </div>
            <div>
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <span>Whisper Audio Transcriber</span>
                <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  Native AI
                </span>
              </h3>
              <p className="text-xs text-gray-400">
                Extract lyrics and vocal cues directly into timestamped LRC or script scenes.
              </p>
            </div>
          </div>
          <button 
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-5 custom-scrollbar">

          {/* 1. Audio Source Selection */}
          <div className="space-y-2">
            <label className="text-xs font-bold text-gray-300 uppercase tracking-wider flex items-center gap-1.5">
              <Music size={14} className="text-blue-400" />
              <span>1. Audio Source</span>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSourceMode('current')}
                disabled={!activeAudioFile && !activeAudioUrl}
                className={`p-3 rounded-xl border text-left flex flex-col gap-1 transition-all ${
                  sourceMode === 'current'
                    ? 'border-emerald-500/50 bg-emerald-950/20 text-white'
                    : (!activeAudioFile && !activeAudioUrl)
                    ? 'border-white/5 bg-black/20 text-gray-600 cursor-not-allowed'
                    : 'border-white/10 bg-black/40 text-gray-400 hover:border-white/20'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold">Loaded Project Audio</span>
                  {sourceMode === 'current' && <Check size={14} className="text-emerald-400" />}
                </div>
                <span className="text-[11px] text-gray-400 truncate">
                  {activeAudioFileName || (activeAudioUrl ? 'Active Audio Track' : 'None loaded')}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSourceMode('file');
                  fileInputRef.current?.click();
                }}
                className={`p-3 rounded-xl border text-left flex flex-col gap-1 transition-all ${
                  sourceMode === 'file'
                    ? 'border-emerald-500/50 bg-emerald-950/20 text-white'
                    : 'border-white/10 bg-black/40 text-gray-400 hover:border-white/20'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold">Upload Audio File</span>
                  {sourceMode === 'file' && <Check size={14} className="text-emerald-400" />}
                </div>
                <span className="text-[11px] text-gray-400 truncate">
                  {selectedFile ? selectedFile.name : 'Choose MP3 / WAV / M4A...'}
                </span>
              </button>
            </div>
            <input 
              type="file" 
              ref={fileInputRef} 
              accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac,.webm" 
              onChange={handleFileChange}
              className="hidden" 
            />
          </div>

          {/* 2. Transcription Engine */}
          <div className="space-y-2">
            <label className="text-xs font-bold text-gray-300 uppercase tracking-wider flex items-center gap-1.5">
              <Zap size={14} className="text-amber-400" />
              <span>2. Whisper Engine</span>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setEngine('cloud')}
                className={`p-3 rounded-xl border text-left flex flex-col gap-1 transition-all ${
                  engine === 'cloud'
                    ? 'border-purple-500/50 bg-purple-950/20 text-white'
                    : 'border-white/10 bg-black/40 text-gray-400 hover:border-white/20'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Globe size={14} className="text-purple-400" />
                    <span className="text-xs font-semibold">Cloud Whisper</span>
                  </div>
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300">
                    BEST FOR SONGS
                  </span>
                </div>
                <span className="text-[11px] text-gray-400">
                  Full 1.5B Whisper Large v3 on Pollinations (free tier) — hears singing over loud instruments!
                </span>
              </button>

              <button
                type="button"
                onClick={() => setEngine('browser')}
                className={`p-3 rounded-xl border text-left flex flex-col gap-1 transition-all ${
                  engine === 'browser'
                    ? 'border-emerald-500/50 bg-emerald-950/20 text-white'
                    : 'border-white/10 bg-black/40 text-gray-400 hover:border-white/20'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <ShieldCheck size={14} className="text-emerald-400" />
                    <span className="text-xs font-semibold">In-Browser Whisper</span>
                  </div>
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                    OFFLINE / VOICE
                  </span>
                </div>
                <span className="text-[11px] text-gray-400">
                  100% local WASM with vocal EQ &amp; anti-loop chunking. Best for vocals/voiceovers.
                </span>
              </button>
            </div>

            {/* In-Browser Settings */}
            {engine === 'browser' && (
              <div className="p-3 bg-black/40 border border-white/5 rounded-xl space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-gray-400">Local Model Size:</span>
                  <select
                    value={browserModel}
                    onChange={(e) => setBrowserModel(e.target.value)}
                    className="bg-[#1a1a20] border border-white/10 rounded-lg px-2.5 py-1 text-xs text-white outline-none focus:border-emerald-500"
                  >
                    <option value="Xenova/whisper-small.en">Whisper Small (English, ~150MB — Best Local Lyrics)</option>
                    <option value="Xenova/whisper-base.en">Whisper Base (English, ~74MB — Balanced)</option>
                    <option value="Xenova/whisper-base">Whisper Base (Multilingual, ~74MB)</option>
                    <option value="Xenova/whisper-tiny.en">Whisper Tiny (English, ~39MB — Speech/Voice Only)</option>
                  </select>
                </div>
                <label className="flex items-center gap-2 text-[11px] text-emerald-300/90 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={vocalFocus}
                    onChange={(e) => setVocalFocus(e.target.checked)}
                    className="accent-emerald-500 rounded"
                  />
                  <span>Vocal-Focus EQ (cuts sub-bass/kick &amp; boosts 2.2kHz vocals to stop [MUSIC] loops)</span>
                </label>
              </div>
            )}

            {/* Cloud Settings */}
            {engine === 'cloud' && (
              <div className="p-3 bg-black/40 border border-white/5 rounded-xl space-y-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <span className="text-gray-400 w-24 shrink-0">Endpoint:</span>
                  <input
                    type="text"
                    value={cloudEndpoint}
                    onChange={(e) => setCloudEndpoint(e.target.value)}
                    placeholder="https://gen.pollinations.ai/v1/audio/transcriptions"
                    className="flex-1 bg-[#1a1a20] border border-white/10 rounded px-2 py-1 text-xs text-white"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-gray-400 w-24 shrink-0">Model:</span>
                  <select
                    value={cloudModel}
                    onChange={(e) => setCloudModel(e.target.value)}
                    className="flex-1 bg-[#1a1a20] border border-white/10 rounded px-2 py-1 text-xs text-white"
                  >
                    <option value="openai/whisper-large-v3">openai/whisper-large-v3 (Pollinations FREE — Best for Songs!)</option>
                    <option value="microsoft/mai-transcribe-2">microsoft/mai-transcribe-2 (Pollinations FREE — Timestamped)</option>
                    <option value="openai/gpt-transcribe">openai/gpt-transcribe (Pollinations FREE)</option>
                    <option value="community/Catniti/whisper-large-v3-turbo">community/Catniti/whisper-large-v3-turbo (Community FREE)</option>
                    <option value="openai/whisper-large-v3-turbo">openai/whisper-large-v3-turbo (Paid Pollen / Groq)</option>
                    <option value="elevenlabs/scribe-v3">elevenlabs/scribe-v3 (Paid Pollen — Speaker Labels)</option>
                    <option value="whisper-1">whisper-1 (OpenAI)</option>
                  </select>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-gray-400 w-24 shrink-0">API Key / Token:</span>
                  <input
                    type="password"
                    value={cloudApiKey}
                    onChange={(e) => setCloudApiKey(e.target.value)}
                    placeholder="Pollinations Token / Groq Key / OpenAI Key"
                    className="flex-1 bg-[#1a1a20] border border-white/10 rounded px-2 py-1 text-xs text-white"
                  />
                </div>
              </div>
            )}
          </div>

          {/* 3. Output Format & Language */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 bg-black/30 border border-white/5 rounded-xl text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-gray-300 font-medium">
                <Sliders size={14} className="text-cyan-400" />
                <span>Format:</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setOutputFormat('lrc');
                    if (result) setEditedText(result.lrc);
                  }}
                  className={`px-2 py-1 rounded-lg border text-xs font-semibold transition-colors ${
                    outputFormat === 'lrc'
                      ? 'border-cyan-500/50 bg-cyan-950/30 text-cyan-300'
                      : 'border-white/5 text-gray-400 hover:text-white'
                  }`}
                >
                  LRC [00:12]
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOutputFormat('plain');
                    if (result) setEditedText(result.text);
                  }}
                  className={`px-2 py-1 rounded-lg border text-xs font-semibold transition-colors ${
                    outputFormat === 'plain'
                      ? 'border-cyan-500/50 bg-cyan-950/30 text-cyan-300'
                      : 'border-white/5 text-gray-400 hover:text-white'
                  }`}
                >
                  Plain
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 border-t sm:border-t-0 sm:border-l border-white/5 pt-2 sm:pt-0 sm:pl-3">
              <span className="text-gray-400">Language:</span>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="bg-[#1a1a20] border border-white/10 rounded px-2 py-1 text-xs text-white outline-none focus:border-cyan-500"
              >
                <option value="en">English</option>
                <option value="auto">Auto-Detect</option>
                <option value="es">Spanish</option>
                <option value="fr">French</option>
                <option value="de">German</option>
                <option value="ja">Japanese</option>
                <option value="ko">Korean</option>
              </select>
            </div>
          </div>

          {/* Progress / Status Display */}
          {isTranscribing && progressState && (
            <div className="p-4 bg-emerald-950/20 border border-emerald-500/30 rounded-xl space-y-2.5">
              <div className="flex justify-between items-center text-xs">
                <span className="text-emerald-300 font-semibold flex items-center gap-2">
                  <Loader2 size={14} className="animate-spin text-emerald-400" />
                  <span>{progressState.message}</span>
                </span>
                <span className="text-emerald-400 font-mono font-bold">{progressState.progress}%</span>
              </div>
              <div className="w-full h-1.5 bg-black/50 rounded-full overflow-hidden">
                <div 
                  className="h-full bg-gradient-to-r from-emerald-500 to-cyan-400 transition-all duration-300 rounded-full"
                  style={{ width: `${progressState.progress}%` }}
                />
              </div>
            </div>
          )}

          {/* Error Message */}
          {error && (
            <div className="p-3.5 bg-red-950/35 border border-red-500/40 rounded-xl text-xs text-red-200 flex items-start gap-2.5">
              <AlertCircle size={16} className="text-red-400 shrink-0 mt-0.5" />
              <div className="space-y-2 flex-1 min-w-0">
                <div className="font-bold text-red-300">
                  {errorFixUrl ? 'Pollinations Audio Permission Needed' : 'Transcription Failed'}
                </div>
                <p className="text-gray-200 break-words leading-relaxed">{error}</p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {errorFixUrl && (
                    <a
                      href={errorFixUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-r from-pink-600 to-purple-600 hover:from-pink-500 hover:to-purple-500 text-white font-bold text-xs transition-all shadow-sm"
                    >
                      <Key size={12} />
                      <span>Unlock Audio Permission on Pollinations</span>
                      <ExternalLink size={11} />
                    </a>
                  )}
                  {engine === 'cloud' && (
                    <button
                      type="button"
                      onClick={() => {
                        setEngine('browser');
                        handleStartTranscription('browser');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 text-emerald-200 border border-emerald-500/40 font-bold text-xs transition-colors"
                    >
                      <ShieldCheck size={12} />
                      <span>Run Free In-Browser Whisper Instead</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Transcribed Output Preview Box */}
          {editedText && (
            <div className="space-y-2 animate-in fade-in duration-300">
              <div className="flex justify-between items-center">
                <label className="text-xs font-bold text-gray-300 uppercase tracking-wider flex items-center gap-1.5">
                  <Sparkles size={14} className="text-emerald-400" />
                  <span>Transcribed Lyrics Preview (Editable)</span>
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="px-2 py-0.5 text-[11px] font-medium bg-white/5 hover:bg-white/10 text-gray-300 border border-white/10 rounded flex items-center gap-1"
                  >
                    {copied ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownload}
                    className="px-2 py-0.5 text-[11px] font-medium bg-white/5 hover:bg-white/10 text-gray-300 border border-white/10 rounded flex items-center gap-1"
                  >
                    <Download size={11} />
                    <span>Download</span>
                  </button>
                </div>
              </div>
              <textarea
                value={editedText}
                onChange={(e) => setEditedText(e.target.value)}
                rows={8}
                className="w-full bg-[#0a0a0d] border border-white/10 rounded-xl p-3 text-xs font-mono text-gray-200 outline-none focus:border-emerald-500 custom-scrollbar leading-relaxed"
                placeholder="Transcribed lyrics will appear here..."
              />
            </div>
          )}

        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 border-t border-white/10 flex justify-between items-center bg-white/[0.02]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-gray-400 hover:text-white hover:bg-white/5 rounded-xl transition-colors"
          >
            Cancel
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleStartTranscription()}
              disabled={isTranscribing}
              className="px-4 py-2 text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl flex items-center gap-1.5 shadow-lg shadow-emerald-950/40 disabled:opacity-50 transition-all"
            >
              {isTranscribing ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  <span>Transcribing...</span>
                </>
              ) : (
                <>
                  <Mic size={14} />
                  <span>Transcribe Audio</span>
                </>
              )}
            </button>

            {editedText && (
              <button
                type="button"
                onClick={handleApply}
                className="px-4 py-2 text-xs font-bold bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white rounded-xl flex items-center gap-1.5 shadow-lg shadow-indigo-950/40 transition-all"
              >
                <Sparkles size={14} />
                <span>Apply to Script & Lyrics</span>
              </button>
            )}
          </div>
        </div>

      </div>
    </div>
  );
};
export default WhisperTranscriptionModal;
