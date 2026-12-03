import React, { useState } from 'react';
import {
  Sparkles,
  Loader2,
  RotateCcw,
  Link as LinkIcon,
  Film,
  AlertCircle,
  ExternalLink,
  Key,
  Check,
  Video,
} from 'lucide-react';
import {
  CAMERA_PRESET_CHIPS,
  enhanceMotionPromptWithPollinations,
  I2VEnhancerError,
} from './i2vMotionEnhancerService';

export interface I2VSceneLike {
  id: string;
  lyric: string;
  description?: string;
  imagePrompt: string;
  videoPrompts: string[];
  soraPrompt: string;
  duration: number;
  generatedImage?: string;
  cameraMovement?: string;
  motionContinuation?: boolean;
  i2vMotionPrompt?: string;
  previousMotionPrompt?: string;
}

interface I2VMotionEnhancerProps {
  scene: I2VSceneLike;
  previousScene: I2VSceneLike | null;
  sceneIndex: number;
  pollinationsApiKey: string;
  pollinationsUrl: string;
  onUpdateScene: (patch: Partial<I2VSceneLike>) => void;
  onOpenSettings?: () => void;
  onNotify?: (msg: string) => void;
  onInputFocus?: () => void;
  onInputBlur?: () => void;
}

export const I2VMotionEnhancer: React.FC<I2VMotionEnhancerProps> = ({
  scene,
  previousScene,
  sceneIndex,
  pollinationsApiKey,
  pollinationsUrl,
  onUpdateScene,
  onOpenSettings,
  onNotify,
  onInputFocus,
  onInputBlur,
}) => {
  const [isEnhancing, setIsEnhancing] = useState(false);
  const [statusError, setStatusError] = useState<{
    message: string;
    isKeyIssue?: boolean;
    fixUrl?: string;
  } | null>(null);
  const [justEnhanced, setJustEnhanced] = useState(false);

  const canContinue = sceneIndex > 0 && previousScene !== null;
  const isContinuation = canContinue && Boolean(scene.motionContinuation);

  // Active I2V motion prompt seamlessly reflects i2vMotionPrompt -> soraPrompt -> Dynamic/Subtle videoPrompt
  const activePrompt =
    scene.i2vMotionPrompt ??
    scene.soraPrompt ??
    scene.videoPrompts?.[1] ??
    scene.videoPrompts?.[0] ??
    '';

  const prevMotionText = previousScene
    ? (
        previousScene.i2vMotionPrompt ||
        previousScene.soraPrompt ||
        previousScene.videoPrompts?.[1] ||
        previousScene.videoPrompts?.[0] ||
        previousScene.description ||
        ''
      ).trim()
    : '';

  const applyMotionValue = (nextText: string, extraPatch?: Partial<I2VSceneLike>) => {
    const nextVideoPrompts = Array.isArray(scene.videoPrompts) ? [...scene.videoPrompts] : ['', '', ''];
    while (nextVideoPrompts.length < 3) nextVideoPrompts.push('');
    // Keep Dynamic slot & Sora prompt synced so every export (JSON, TXT, CSV, Comfy, Kaggle, Flow, ZIP) receives it
    nextVideoPrompts[1] = nextText;
    onUpdateScene({
      i2vMotionPrompt: nextText,
      soraPrompt: nextText,
      videoPrompts: nextVideoPrompts,
      ...extraPatch,
    });
  };

  const handleChipClick = (chip: string) => {
    setStatusError(null);
    const trimmed = activePrompt.trim();
    if (!trimmed) {
      applyMotionValue(chip);
      return;
    }
    if (trimmed.toLowerCase().includes(chip.toLowerCase())) {
      return;
    }
    const separator = /[.,;!?]$/.test(trimmed) ? ' ' : ', ';
    applyMotionValue(`${trimmed}${separator}${chip}`);
  };

  const handleToggleMode = (continuation: boolean) => {
    if (continuation && !canContinue) return;
    setStatusError(null);
    onUpdateScene({ motionContinuation: continuation });
  };

  const handleEnhance = async () => {
    setStatusError(null);
    const effectiveKey =
      (pollinationsApiKey || '').trim() ||
      (typeof window !== 'undefined' ? (localStorage.getItem('audioarc_pollinations_key') || '').trim() : '');

    const roughNote = activePrompt.trim() || scene.description?.trim() || scene.lyric?.trim() || '';
    if (!roughNote) {
      setStatusError({
        message: 'Type a brief camera/action note or tap a Camera Preset chip first.',
      });
      return;
    }

    setIsEnhancing(true);
    try {
      const enhanced = await enhanceMotionPromptWithPollinations({
        roughNote,
        apiKey: effectiveKey,
        endpointBaseUrl: pollinationsUrl || 'https://gen.pollinations.ai/v1',
        isContinuation,
        previousMotionPrompt: isContinuation ? prevMotionText : undefined,
        previousCameraMovement: isContinuation ? previousScene?.cameraMovement : undefined,
        previousHasKeyframe: isContinuation ? Boolean(previousScene?.generatedImage) : false,
        currentSceneDuration: scene.duration,
        currentSceneLyric: scene.lyric,
      });

      // Preserve the original rough note for 1-click Undo / Revert
      const savedOriginal = scene.previousMotionPrompt ?? roughNote;
      applyMotionValue(enhanced, { previousMotionPrompt: savedOriginal });
      setJustEnhanced(true);
      setTimeout(() => setJustEnhanced(false), 2600);
      onNotify?.(
        `Enhanced Scene ${sceneIndex + 1} I2V motion prompt${isContinuation ? ' (continued from Scene ' + sceneIndex + ')' : ''}!`
      );
    } catch (err: any) {
      const isEnhErr = err instanceof I2VEnhancerError;
      const isKeyIssue =
        (isEnhErr && (err.code === 'MISSING_KEY' || err.status === 401 || err.status === 403)) ||
        /api key|unauthorized|forbidden/i.test(err?.message || '');
      const msg = err?.message || 'Failed to enhance motion prompt.';
      setStatusError({
        message: msg,
        isKeyIssue,
        fixUrl: isEnhErr ? err.fixUrl : undefined,
      });
      onNotify?.(isKeyIssue ? 'Pollinations API key needed for Enhance Motion.' : `Enhance Motion error: ${msg}`);
    } finally {
      setIsEnhancing(false);
    }
  };

  const handleRevert = () => {
    if (scene.previousMotionPrompt === undefined) return;
    const original = scene.previousMotionPrompt;
    setStatusError(null);
    applyMotionValue(original, { previousMotionPrompt: undefined });
    onNotify?.(`Reverted Scene ${sceneIndex + 1} motion prompt to original note.`);
  };

  return (
    <div
      className="rounded-lg bg-gradient-to-br from-cyan-950/35 via-[#12141c] to-purple-950/30 border border-cyan-500/30 p-3 space-y-2.5"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Top Header: Title + Mode Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Video size={12} className="text-cyan-400 shrink-0" />
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-cyan-200">
            I2V Motion Prompt
          </span>
          <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
            Wan 2.2 · LTX-2.5
          </span>
        </div>

        {/* Mode Toggle: Fresh Shot vs Continue From Previous Clip */}
        <div className="inline-flex items-center bg-black/50 border border-white/10 rounded-lg p-0.5 text-[10px]">
          <button
            type="button"
            onClick={() => handleToggleMode(false)}
            className={`px-2 py-0.5 rounded-md font-semibold flex items-center gap-1 transition-all ${
              !isContinuation
                ? 'bg-cyan-600/35 text-cyan-100 border border-cyan-400/40 shadow-sm'
                : 'text-gray-400 hover:text-gray-200 border border-transparent'
            }`}
            title="Start a fresh camera move and lighting beat for this shot"
          >
            <Film size={10} />
            <span>Fresh Shot</span>
          </button>
          <button
            type="button"
            disabled={!canContinue}
            onClick={() => handleToggleMode(true)}
            className={`px-2 py-0.5 rounded-md font-semibold flex items-center gap-1 transition-all disabled:opacity-35 disabled:cursor-not-allowed ${
              isContinuation
                ? 'bg-purple-600/40 text-purple-100 border border-purple-400/50 shadow-sm'
                : 'text-gray-400 hover:text-gray-200 border border-transparent'
            }`}
            title={
              canContinue
                ? `Carry forward camera momentum & lighting from Scene #${sceneIndex}`
                : 'Frame continuation is available starting on Scene #2'
            }
          >
            <LinkIcon size={10} />
            <span>Continue From Previous Clip</span>
          </button>
        </div>
      </div>

      {/* Continuation Context Preview Strip */}
      {isContinuation && (
        <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-md bg-purple-950/35 border border-purple-500/30 text-[10px] text-purple-200">
          <LinkIcon size={11} className="text-purple-400 shrink-0" />
          <div className="min-w-0 flex-1 truncate">
            <span className="font-bold text-purple-300">Continuing from Shot #{sceneIndex}:</span>{' '}
            <span className="text-gray-300">
              {prevMotionText
                ? prevMotionText.slice(0, 120) + (prevMotionText.length > 120 ? '…' : '')
                : 'Previous shot has no motion prompt yet — will bridge smoothly.'}
            </span>
          </div>
          {previousScene?.generatedImage && (
            <span className="text-[9px] font-mono bg-purple-500/20 text-purple-200 px-1.5 py-0.5 rounded border border-purple-400/30 shrink-0">
              + Prev Frame
            </span>
          )}
        </div>
      )}

      {/* Camera Preset Chips */}
      <div className="flex items-center gap-1.5 flex-wrap">
        <span className="text-[9px] font-bold uppercase tracking-wider text-gray-500 mr-0.5">
          Camera:
        </span>
        {CAMERA_PRESET_CHIPS.map((chip) => {
          const isIncluded = activePrompt.toLowerCase().includes(chip.toLowerCase());
          return (
            <button
              key={chip}
              type="button"
              onClick={() => handleChipClick(chip)}
              className={`text-[10px] px-2 py-0.5 rounded-full border transition-all ${
                isIncluded
                  ? 'bg-cyan-500/25 text-cyan-200 border-cyan-400/50 font-semibold'
                  : 'bg-black/40 hover:bg-cyan-950/50 text-gray-300 hover:text-cyan-200 border-white/10 hover:border-cyan-400/40'
              }`}
              title={`Append "${chip}" to motion prompt`}
            >
              + {chip}
            </button>
          );
        })}
      </div>

      {/* Active Motion Prompt Textarea */}
      <textarea
        value={activePrompt}
        onChange={(e) => {
          setStatusError(null);
          applyMotionValue(e.target.value);
        }}
        onFocus={onInputFocus}
        onBlur={onInputBlur}
        placeholder='Enter rough action/camera note (e.g. "slow push in as fog rolls past neon sign, blinking softly") then click Enhance Motion...'
        rows={3}
        className="w-full bg-black/50 border border-cyan-500/25 focus:border-cyan-400/60 rounded-lg p-2.5 text-xs text-gray-200 placeholder-gray-500 outline-none resize-y min-h-[68px] custom-scrollbar leading-relaxed"
      />

      {/* Action Bar: Enhance Motion + Undo/Revert */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleEnhance}
            disabled={isEnhancing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-r from-cyan-600 to-purple-600 hover:from-cyan-500 hover:to-purple-500 text-white text-[11px] font-bold shadow-md shadow-cyan-950/40 disabled:opacity-50 transition-all"
            title="Enhance motion prompt via Pollinations OpenAI for Wan 2.2 & LTX-2.5 (60–90 words, pure motion & lighting)"
          >
            {isEnhancing ? (
              <>
                <Loader2 size={12} className="animate-spin" />
                <span>Enhancing Motion...</span>
              </>
            ) : justEnhanced ? (
              <>
                <Check size={12} className="text-emerald-300" />
                <span>Enhanced!</span>
              </>
            ) : (
              <>
                <Sparkles size={12} />
                <span>Enhance Motion</span>
              </>
            )}
          </button>

          {scene.previousMotionPrompt !== undefined && (
            <button
              type="button"
              onClick={handleRevert}
              disabled={isEnhancing}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white border border-white/15 text-[10px] font-semibold transition-colors disabled:opacity-40"
              title="Revert back to your original rough note before enhancement"
            >
              <RotateCcw size={11} />
              <span>Undo / Revert</span>
            </button>
          )}
        </div>

        <span className="text-[10px] text-gray-500">
          Auto-syncs to JSON, ZIP, Comfy, Flow &amp; Kaggle exports
        </span>
      </div>

      {/* Inline API Key / Status Feedback */}
      {statusError && (
        <div className="p-2.5 rounded-lg bg-red-950/40 border border-red-500/40 text-[11px] text-red-200 flex items-start gap-2">
          <AlertCircle size={14} className="text-red-400 shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0 space-y-1.5">
            <p className="leading-snug break-words">{statusError.message}</p>
            <div className="flex flex-wrap items-center gap-2">
              {statusError.fixUrl && (
                <a
                  href={statusError.fixUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-pink-600/30 hover:bg-pink-600/50 text-pink-200 border border-pink-400/40 text-[10px] font-bold transition-colors"
                >
                  <Key size={10} />
                  <span>Grant Pollinations Access</span>
                  <ExternalLink size={10} />
                </a>
              )}
              {statusError.isKeyIssue && onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-white border border-white/15 text-[10px] font-bold transition-colors"
                >
                  <Key size={10} />
                  <span>Open Pollinations Settings</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
