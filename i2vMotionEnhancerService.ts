/**
 * i2vMotionEnhancerService.ts
 * Image-to-Video (I2V) Motion Prompt Enhancer & Frame Continuation service
 * powered by Pollinations OpenAI-compatible text endpoint (Wan 2.2 & LTX-2.5 tuned).
 */

export const CAMERA_PRESET_CHIPS: readonly string[] = [
  'Slow Dolly Push-In',
  '35mm Anamorphic Lens Flare',
  'Handheld Tension Micro-Jitter',
  'Slow Orbit Around Subject',
  'Subtle Dutch Tilt + Rack Focus',
  'Parallax Pan + Drifting Dust',
];

export const I2V_ENHANCER_SYSTEM_PROMPT = `You are an expert Image-to-Video (I2V) cinematographer and prompt engineer for Wan 2.2 and LTX-2.5. Convert the user's brief action note into a single, vivid, 60-to-90-word motion prompt.
Rules:
1. DO NOT re-describe static subject appearance, clothing, or background details already visible in the source image—focus strictly on MOTION, CAMERA CHOREOGRAPHY, and LIGHTING CHANGES.
2. Specify exact camera mechanics (e.g., slow dolly push-in, handheld micro-jitter, subtle Dutch tilt, rack focus, 35mm anamorphic lens flare).
3. Describe realistic secondary physics (e.g., dust motes drifting through volumetric light beams, fabric shifting, natural blinking, flickering shadows).
4. If a previous shot's motion prompt is provided for frame continuation, smoothly carry forward or evolve its camera momentum and lighting without jarring resets.
5. Output ONLY the enhanced prompt text with no intro, quotes, or commentary.`;

export class I2VEnhancerError extends Error {
  code?: string;
  status?: number;
  fixUrl?: string;

  constructor(message: string, opts?: { code?: string; status?: number; fixUrl?: string }) {
    super(message);
    this.name = 'I2VEnhancerError';
    this.code = opts?.code;
    this.status = opts?.status;
    this.fixUrl = opts?.fixUrl;
  }
}

export interface EnhanceMotionParams {
  roughNote: string;
  apiKey: string;
  endpointBaseUrl?: string;
  isContinuation?: boolean;
  previousMotionPrompt?: string;
  previousCameraMovement?: string;
  previousHasKeyframe?: boolean;
  currentSceneDuration?: number;
  currentSceneLyric?: string;
}

export async function enhanceMotionPromptWithPollinations(
  params: EnhanceMotionParams
): Promise<string> {
  const apiKey = (params.apiKey || '').trim();
  if (!apiKey) {
    throw new I2VEnhancerError(
      'Missing Pollinations API key. Click the Pollinations Connect button in the top header or enter your key in Settings to use Enhance Motion.',
      { code: 'MISSING_KEY', status: 401 }
    );
  }

  const roughNote = (params.roughNote || '').trim();
  if (!roughNote) {
    throw new I2VEnhancerError(
      'Enter a brief action or camera note (or tap a Camera Preset chip) before enhancing.',
      { code: 'EMPTY_NOTE' }
    );
  }

  const base = (params.endpointBaseUrl || 'https://gen.pollinations.ai/v1').replace(/\/+$/, '');
  const endpoint = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;

  const userLines: string[] = [];
  if (params.isContinuation && params.previousMotionPrompt?.trim()) {
    userLines.push(
      `FRAME CONTINUATION MODE: Seamlessly continue camera momentum and lighting evolution from the previous clip.`
    );
    userLines.push(`Previous Shot Motion Prompt: ${params.previousMotionPrompt.trim()}`);
    if (params.previousCameraMovement && params.previousCameraMovement !== 'none') {
      userLines.push(`Previous Shot Camera Move: ${params.previousCameraMovement}`);
    }
    if (params.previousHasKeyframe) {
      userLines.push(`Frame Context: Continuing visually from the previous shot's generated keyframe.`);
    }
    userLines.push('');
  } else {
    userLines.push('SHOT MODE: Fresh Shot (establish crisp initial camera choreography and lighting movement).');
    userLines.push('');
  }

  userLines.push(`User Action / Camera Note: ${roughNote}`);
  if (params.currentSceneDuration) {
    userLines.push(`Clip Duration Target: ~${params.currentSceneDuration}s`);
  }
  if (params.currentSceneLyric?.trim()) {
    userLines.push(`Emotional / Musical Cue: "${params.currentSceneLyric.trim()}"`);
  }

  const messages = [
    { role: 'system', content: I2V_ENHANCER_SYSTEM_PROMPT },
    { role: 'user', content: userLines.join('\n') },
  ];

  // Pollinations' `openai` alias routes to openai/gpt-5.4-nano which rejects custom `temperature` with HTTP 400.
  // Omit `temperature` on `openai` and fall back to `tencent/hy4.1-flash` if `openai` fails.
  const modelsToTry = ['openai', 'tencent/hy4.1-flash'];
  let response: Response | null = null;
  let rawErr = '';

  for (const model of modelsToTry) {
    const bodyObj: Record<string, any> = { model, messages };
    if (model !== 'openai') bodyObj.temperature = 0.7;

    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(bodyObj),
    });

    if (response.ok) break;
    rawErr = await response.text();
    if (response.status === 401) break; // Invalid key won't succeed on another model
  }

  if (!response || !response.ok) {
    const status = response?.status || 500;
    let msg = `Pollinations API error (${status}).`;
    let code: string | undefined;
    let fixUrl: string | undefined;

    try {
      const parsed = JSON.parse(rawErr);
      const errObj = parsed?.error || parsed;
      if (errObj?.message) msg = String(errObj.message);
      if (errObj?.code) code = String(errObj.code);
      if (errObj?.fixUrl && typeof errObj.fixUrl === 'string') fixUrl = errObj.fixUrl;
    } catch {
      if (rawErr.trim()) msg = `Pollinations API error (${status}): ${rawErr.slice(0, 220)}`;
    }

    if (status === 401 || status === 403) {
      msg = `Invalid or unauthorized Pollinations API key (${status}): ${msg}`;
    }

    throw new I2VEnhancerError(msg, { status, code, fixUrl });
  }

  const data = await response.json();
  const content: string =
    data?.choices?.[0]?.message?.content ||
    data?.choices?.[0]?.text ||
    '';

  const cleaned = content
    .trim()
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/^(?:Motion Prompt|Enhanced Prompt)\s*:\s*/i, '')
    .trim();

  if (!cleaned) {
    throw new I2VEnhancerError('Pollinations returned an empty motion prompt. Please try again.');
  }

  return cleaned;
}
