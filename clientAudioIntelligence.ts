/**
 * Client-Side Audio & Lyric Intelligence Engine
 * 
 * Provides 100% browser-native audio scene segmentation, beat synchronization,
 * and lyric alignment using the Web Audio API. Eliminates the requirement for
 * proprietary multimodal cloud APIs, allowing full director functionality
 * across Perchance, Pollinations, local LLMs, and standard OpenAI endpoints.
 */

import { AudioBeatDrop, detectAudioPeakDrops } from './beatDetection';

export interface AudioArcBeat {
  lyric: string;
  beat?: string;
  duration: number;
  groupName: string;
  startTime?: string;
  endTime?: string;
  energyLevel?: 'low' | 'medium' | 'high' | 'peak';
}

export interface ClientBeatsOptions {
  minSceneDuration?: number;    // Default: 5.0s
  maxSceneDuration?: number;    // Default: 10.0s
  targetSceneDuration?: number; // Default: 7.0s
  sensitivity?: number;         // 0 to 100, default: 50
}

/**
 * Format seconds into MM:SS string
 */
export function formatTimeSeconds(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

/**
 * Parses raw lyric text into structured lines and section headings.
 */
export function parseLyricSections(lyricsText: string): { group: string; lines: string[] }[] {
  if (!lyricsText || !lyricsText.trim()) return [];

  const rawLines = lyricsText.split('\n').map(l => l.trim());
  const sections: { group: string; lines: string[] }[] = [];
  let currentGroup = 'Verse';
  let currentLines: string[] = [];

  for (const line of rawLines) {
    if (!line) {
      if (currentLines.length > 0) {
        sections.push({ group: currentGroup, lines: [...currentLines] });
        currentLines = [];
      }
      continue;
    }

    // Detect section headers like [Verse 1], [Chorus], [Bridge], [Intro], [Drop]
    const headerMatch = line.match(/^\[([A-Za-z0-9\s\-–]+)\]$/);
    if (headerMatch) {
      if (currentLines.length > 0) {
        sections.push({ group: currentGroup, lines: [...currentLines] });
        currentLines = [];
      }
      currentGroup = headerMatch[1].trim();
      continue;
    }

    // Ignore SFX markers if alone, or keep as lyric cue
    currentLines.push(line);
  }

  if (currentLines.length > 0) {
    sections.push({ group: currentGroup, lines: [...currentLines] });
  }

  return sections;
}

/**
 * Flattens parsed lyric sections into an array of clean lines with group annotations.
 */
export function extractCleanLyricLines(lyricsText: string): { group: string; line: string }[] {
  const sections = parseLyricSections(lyricsText);
  const results: { group: string; line: string }[] = [];

  for (const sec of sections) {
    for (const line of sec.lines) {
      results.push({ group: sec.group, line });
    }
  }

  return results;
}

/**
 * Generates client-side timed scene beats from Web Audio metrics and lyrics.
 * Slices the audio into scenes strictly between 5.0 and 10.0 seconds (by default),
 * snapped to musical beat peaks and drops, with clean contiguous musical sections.
 */
export function generateClientSideBeats(
  audioDuration: number,
  intensityData: number[] | null,
  detectedDrops: AudioBeatDrop[] = [],
  lyricsText: string = '',
  options: ClientBeatsOptions = {}
): AudioArcBeat[] {
  const exactDuration = Math.max(4, Math.round((audioDuration || 60) * 10) / 10);
  const minDur = Math.min(options.minSceneDuration ?? 5.0, exactDuration);
  const maxDur = Math.max(minDur, options.maxSceneDuration ?? 10.0);
  // 1. Determine target scene duration (7.0s default -> ~34 scenes for a 4-minute song)
  const targetDur = Math.max(minDur, Math.min(maxDur, options.targetSceneDuration ?? 7.0));

  // 2. Collect beat drops and high-energy transients
  const dropsToUse = (detectedDrops.length > 0)
    ? detectedDrops
    : (intensityData && intensityData.length > 0)
      ? detectAudioPeakDrops(intensityData, exactDuration, {
          sensitivity: options.sensitivity ?? 50,
          minDistanceSeconds: minDur
        })
      : [];

  // 3. Calculate cut timestamps [0, t1, t2, ..., exactDuration]
  const cutPoints: number[] = [0];
  let currentTime = 0;

  while (currentTime < exactDuration) {
    const remaining = Math.round((exactDuration - currentTime) * 10) / 10;

    // If what's left already fits nicely in one scene [minDur, maxDur], finish cleanly
    if (remaining <= maxDur) {
      break;
    }

    // If what's left is between maxDur and 2*maxDur, split evenly into 2 balanced scenes
    if (remaining <= maxDur * 1.65 && remaining >= minDur * 2) {
      const midCut = Math.round((currentTime + remaining / 2) * 10) / 10;
      cutPoints.push(midCut);
      currentTime = midCut;
      break;
    }

    const idealNext = currentTime + targetDur;

    // Search for a candidate beat peak or drop near idealNext (within +/- 2.0s)
    let bestPeak: AudioBeatDrop | null = null;
    let bestDist = Infinity;

    for (const drop of dropsToUse) {
      const dist = Math.abs(drop.time - idealNext);
      const sceneLength = drop.time - currentTime;
      const leftover = exactDuration - drop.time;
      if (sceneLength >= minDur && sceneLength <= maxDur && leftover >= minDur && dist <= 2.0) {
        const weight = drop.isDrop ? 0.5 : 1.0;
        const score = dist * weight;
        if (score < bestDist) {
          bestDist = score;
          bestPeak = drop;
        }
      }
    }

    let nextCut = bestPeak ? Math.round(bestPeak.time * 10) / 10 : Math.round(idealNext * 10) / 10;

    // Ensure duration constraints
    if (nextCut - currentTime < minDur) nextCut = Math.round((currentTime + minDur) * 10) / 10;
    if (nextCut - currentTime > maxDur) nextCut = Math.round((currentTime + maxDur) * 10) / 10;

    // Prevent tiny trailing sliver (< minDur) at the end of the track
    if (exactDuration - nextCut < minDur) {
      const halfLeft = Math.round((currentTime + (exactDuration - currentTime) / 2) * 10) / 10;
      if (halfLeft - currentTime >= minDur && exactDuration - halfLeft >= minDur) {
        cutPoints.push(halfLeft);
        currentTime = halfLeft;
      }
      break;
    }

    cutPoints.push(nextCut);
    currentTime = nextCut;
  }
  cutPoints.push(exactDuration);

  // 4. Calculate raw scene durations
  const rawScenes: { start: number; end: number; duration: number }[] = [];
  for (let i = 0; i < cutPoints.length - 1; i++) {
    const start = cutPoints[i];
    const end = cutPoints[i + 1];
    rawScenes.push({
      start,
      end,
      duration: Math.round((end - start) * 10) / 10
    });
  }

  // 5. Ensure sum equals exactDuration exactly
  const total = rawScenes.reduce((acc, s) => acc + s.duration, 0);
  const diff = Math.round((exactDuration - total) * 10) / 10;
  if (diff !== 0 && rawScenes.length > 0) {
    const last = rawScenes[rawScenes.length - 1];
    last.duration = Math.max(1, Math.round((last.duration + diff) * 10) / 10);
    last.end = exactDuration;
  }

  // 6. Align lyrics and assign clean CONTIGUOUS musical section names
  const lyricLines = extractCleanLyricLines(lyricsText);
  const hasExplicitLyricHeaders = parseLyricSections(lyricsText).some(
    s => s.group && s.group !== 'Verse'
  );
  const totalScenes = rawScenes.length;
  const beats: AudioArcBeat[] = [];

  for (let i = 0; i < totalScenes; i++) {
    const scene = rawScenes[i];
    const progress = (scene.start + scene.duration / 2) / exactDuration;
    const hasDrop = dropsToUse.some(d => d.isDrop && d.time >= scene.start && d.time <= scene.end);

    // Assign contiguous chronological musical sections (never alternating i % 2 or fragmenting groups!)
    let sectionName = 'Main Sequence';
    let energyLevel: 'low' | 'medium' | 'high' | 'peak' = hasDrop ? 'peak' : 'medium';

    if (exactDuration < 45) {
      if (progress < 0.2) {
        sectionName = 'Intro';
        energyLevel = hasDrop ? 'high' : 'low';
      } else if (progress < 0.78) {
        sectionName = 'Main Sequence';
        energyLevel = hasDrop ? 'peak' : 'high';
      } else {
        sectionName = 'Outro';
        energyLevel = 'low';
      }
    } else {
      if (progress < 0.10) {
        sectionName = 'Intro';
        energyLevel = 'low';
      } else if (progress < 0.27) {
        sectionName = 'Verse 1';
        energyLevel = hasDrop ? 'high' : 'medium';
      } else if (progress < 0.44) {
        sectionName = 'Chorus 1';
        energyLevel = hasDrop ? 'peak' : 'high';
      } else if (progress < 0.61) {
        sectionName = 'Verse 2';
        energyLevel = hasDrop ? 'high' : 'medium';
      } else if (progress < 0.73) {
        sectionName = 'Bridge / Buildup';
        energyLevel = 'high';
      } else if (progress < 0.89) {
        sectionName = 'Drop / Climax';
        energyLevel = 'peak';
      } else {
        sectionName = 'Outro';
        energyLevel = 'low';
      }
    }

    // Assign lyric lines
    let sceneLyric = '';
    if (lyricLines.length > 0) {
      const linesPerScene = lyricLines.length / totalScenes;
      const startIdx = Math.floor(i * linesPerScene);
      const endIdx = Math.min(lyricLines.length, Math.floor((i + 1) * linesPerScene));
      const slice = lyricLines.slice(startIdx, Math.max(startIdx + 1, endIdx));

      sceneLyric = slice.map(s => s.line).join(' | ');
      if (hasExplicitLyricHeaders && slice[0] && slice[0].group && slice[0].group !== 'Verse') {
        sectionName = slice[0].group;
      }
    } else {
      const descriptions: Record<string, string> = {
        'Intro': 'Atmospheric opening with ambient texture and subtle instrumentation buildup.',
        'Verse 1': 'Rhythmic groove establishes the visual mood with intimate subject focus.',
        'Chorus 1': 'Melodic hook blooms with dynamic cinematic camera sweeps and rising energy.',
        'Verse 2': 'Driving percussion and evolving visual storytelling as momentum builds.',
        'Bridge / Buildup': 'Harmonic tension rises with dramatic lighting shifts and suspenseful pacing.',
        'Drop / Climax': 'Maximum sonic surge and percussive release with kinetic high-energy visuals.',
        'Main Sequence': 'Rhythmic visual progression synced tightly to the core musical pulse.',
        'Outro': 'Decelerating tempo with lingering atmospheric visuals fading out.'
      };
      sceneLyric = descriptions[sectionName] || `Musical passage with ${energyLevel} energy.`;
    }

    const dropTag = hasDrop ? ' [Beat Peak]' : '';
    beats.push({
      lyric: sceneLyric,
      beat: `Scene ${i + 1} (${formatTimeSeconds(scene.start)} - ${formatTimeSeconds(scene.end)}): ${sectionName}${dropTag}`,
      duration: scene.duration,
      groupName: sectionName,
      startTime: formatTimeSeconds(scene.start),
      endTime: formatTimeSeconds(scene.end),
      energyLevel
    });
  }

  return beats;
}

/**
 * Guarantees that any beat sheet (whether from Gemini, Pollinations, OpenAI, or local LLM)
 * spans the full `audioDuration` with scenes strictly paced between 5–10 seconds each.
 * If an LLM returns too few high-level scenes (e.g., 8 scenes for a 4-minute song),
 * this cleanly subdivides long beats into multi-shot visual continuations and normalizes durations.
 */
export function ensureTimedBeatsForDuration<
  T extends { lyric?: string; beat?: string; duration?: number; groupName?: string }
>(
  rawBeats: T[],
  audioDuration: number,
  options: { minSceneDuration?: number; maxSceneDuration?: number; targetSceneDuration?: number } = {}
): (T & { lyric: string; duration: number; groupName: string })[] {
  const exactDuration = Math.max(4, Math.round(audioDuration * 10) / 10);
  const minDur = Math.min(options.minSceneDuration ?? 5.0, exactDuration);
  const maxDur = Math.max(minDur, options.maxSceneDuration ?? 10.0);
  const targetDur = Math.max(minDur, Math.min(maxDur, options.targetSceneDuration ?? 7.5));

  const minScenes = Math.max(1, Math.ceil(exactDuration / maxDur));
  const targetScenes = Math.max(minScenes, Math.round(exactDuration / targetDur));

  const sourceBeats = (rawBeats || []).filter(b => b && typeof b === 'object');
  if (sourceBeats.length === 0) return [];

  // Normalize initial weights from duration (or default equal weight)
  const weights = sourceBeats.map(b => {
    const d = Number(b.duration);
    return Number.isFinite(d) && d > 0 ? d : 1;
  });
  const totalWeight = weights.reduce((a, b) => a + b, 0) || sourceBeats.length;

  let expanded: (T & { lyric: string; duration: number; groupName: string })[] = [];

  if (sourceBeats.length < minScenes) {
    // Subdivide each beat proportionally so total scenes >= targetScenes and every scene is 5–10s
    const allocations = weights.map(w => Math.max(1, Math.round((w / totalWeight) * targetScenes)));
    // Adjust allocation sum to hit at least minScenes (aiming for targetScenes)
    let allocSum = allocations.reduce((a, b) => a + b, 0);
    while (allocSum < minScenes) {
      // Add a sub-shot to the beat with the largest duration-per-shot ratio
      let bestIdx = 0;
      let bestRatio = -1;
      for (let i = 0; i < allocations.length; i++) {
        const ratio = weights[i] / allocations[i];
        if (ratio > bestRatio) {
          bestRatio = ratio;
          bestIdx = i;
        }
      }
      allocations[bestIdx]++;
      allocSum++;
    }

    const shotVariations = [
      'Establishing angle & atmosphere',
      'Closer emotional perspective & motion',
      'Dynamic camera shift & environmental detail',
      'Cinematic reaction & lighting build',
      'Kinetic visual progression & transition'
    ];

    sourceBeats.forEach((b, beatIdx) => {
      const parts = allocations[beatIdx];
      const baseLyric = (b.lyric || b.beat || `Scene ${beatIdx + 1}`).trim();
      const baseGroup = (b.groupName || '').trim() || `Section ${beatIdx + 1}`;

      // Split multi-line/comma lyrics across sub-shots when possible
      const splitChunks = baseLyric
        .split(/\n|\s*\|\s*|(?<=[.!?])\s+/)
        .map(s => s.trim())
        .filter(Boolean);

      for (let p = 0; p < parts; p++) {
        let partLyric = baseLyric;
        if (splitChunks.length >= parts) {
          const start = Math.floor((p * splitChunks.length) / parts);
          const end = Math.floor(((p + 1) * splitChunks.length) / parts);
          partLyric = splitChunks.slice(start, Math.max(start + 1, end)).join(' / ');
        } else if (parts > 1 && p > 0) {
          partLyric = `${baseLyric} (Shot ${p + 1}/${parts})`;
        }

        const baseBeatAction = b.beat ? b.beat.trim() : baseLyric;
        const variationHint = shotVariations[p % shotVariations.length];

        expanded.push({
          ...b,
          lyric: partLyric,
          beat: parts > 1 ? `${baseBeatAction} — ${variationHint}` : baseBeatAction,
          duration: targetDur,
          groupName: baseGroup
        });
      }
    });
  } else {
    expanded = sourceBeats.map((b, idx) => ({
      ...b,
      lyric: (b.lyric || b.beat || `Scene ${idx + 1}`).trim(),
      duration: Number.isFinite(Number(b.duration)) && Number(b.duration) > 0 ? Number(b.duration) : targetDur,
      groupName: (b.groupName || '').trim() || `Section ${Math.floor(idx / 4) + 1}`
    }));
  }

  // Scale & clamp durations so every scene stays cleanly in [minDur, maxDur] and sums to exactDuration
  const sumBefore = expanded.reduce((acc, s) => acc + s.duration, 0) || expanded.length;
  const scale = exactDuration / sumBefore;
  expanded.forEach(s => {
    const scaled = Math.round(s.duration * scale * 10) / 10;
    s.duration = Math.max(minDur, Math.min(maxDur, scaled));
  });

  // Distribute any rounding/clamping drift gently across scenes while respecting [minDur, maxDur]
  let currentSum = Math.round(expanded.reduce((acc, s) => acc + s.duration, 0) * 10) / 10;
  let drift = Math.round((exactDuration - currentSum) * 10) / 10;
  let guard = 0;
  while (Math.abs(drift) >= 0.1 && guard < 200) {
    guard++;
    const step = drift > 0 ? 0.1 : -0.1;
    let changed = false;
    for (let i = 0; i < expanded.length && Math.abs(drift) >= 0.09; i++) {
      const nextDur = Math.round((expanded[i].duration + step) * 10) / 10;
      if (nextDur >= minDur && nextDur <= maxDur) {
        expanded[i].duration = nextDur;
        drift = Math.round((drift - step) * 10) / 10;
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Final sub-second adjustment on last scene if anything tiny remains
  if (Math.abs(drift) >= 0.1 && expanded.length > 0) {
    const last = expanded[expanded.length - 1];
    last.duration = Math.max(1, Math.round((last.duration + drift) * 10) / 10);
  }

  return expanded;
}

/**
 * Formats user lyrics into a timestamped script with [MM:SS] cues aligned
 * to the detected scene cuts.
 */
export function formatLyricsWithTimestamps(
  lyricsText: string,
  beats: AudioArcBeat[]
): string {
  if (!beats || beats.length === 0) return lyricsText;

  const lines = beats.map((b) => {
    const timeStr = `[${b.startTime || '00:00'}]`;
    const group = b.groupName ? ` [${b.groupName}]` : '';
    return `${timeStr}${group} ${b.lyric}`;
  });

  return lines.join('\n\n');
}

/**
 * Exports storyboard scenes to Perchance-compatible syntax for perchance.org
 */
export function exportToPerchanceGenerator(
  storyboard: any[],
  projectName: string = 'AudioArc Project',
  narrative: string = '',
  styleName: string = 'Cinematic Film'
): string {
  if (!storyboard || storyboard.length === 0) return '';

  const header = `// -------------------------------------------------------------
// Perchance Generator: ${projectName}
// Generated with AudioArc: AI Filmmaking Assistant
// -------------------------------------------------------------

title = ${projectName} - AI Music Video Storyboard
visual_style = ${styleName}
narrative = ${narrative || 'Music video visual journey'}

output
  <h1>[title]</h1>
  <p><b>Visual Style:</b> [visual_style]</p>
  <p><b>Narrative:</b> [narrative]</p>
  <hr>
  [sceneView]

sceneView
  [s = scenes.selectOne, ""]
  <div style="background:#18181b; color:#f4f4f5; padding:16px; border-radius:12px; margin-bottom:16px; font-family:sans-serif; border:1px solid #27272a;">
    <div style="display:flex; justify-content:space-between; margin-bottom:8px;">
      <span style="font-weight:bold; color:#60a5fa;">SCENE [s.number] ([s.time])</span>
      <span style="background:#27272a; padding:2px 8px; border-radius:999px; font-size:12px;">[s.group]</span>
    </div>
    <p style="color:#fbbf24; font-style:italic;">"[s.lyric]"</p>
    <p><b>Visual:</b> [s.description]</p>
    <div style="background:#09090b; padding:10px; border-radius:8px; margin:8px 0; font-size:13px;">
      <span style="color:#a1a1aa; font-weight:bold;">Master Image Prompt:</span><br>
      [s.imagePrompt]
    </div>
    <div style="background:#09090b; padding:10px; border-radius:8px; margin:8px 0; font-size:13px;">
      <span style="color:#34d399; font-weight:bold;">Sora / Veo Video Prompt:</span><br>
      [s.soraPrompt]
    </div>
  </div>

scenes
`;

  const sceneEntries = storyboard.map((s, idx) => {
    const cleanLyric = (s.lyric || '').replace(/[\r\n]+/g, ' ').replace(/"/g, '\\"');
    const cleanDesc = (s.description || '').replace(/[\r\n]+/g, ' ').replace(/"/g, '\\"');
    const cleanImagePrompt = (s.imagePrompt || '').replace(/[\r\n]+/g, ' ').replace(/"/g, '\\"');
    const cleanSoraPrompt = (s.soraPrompt || '').replace(/[\r\n]+/g, ' ').replace(/"/g, '\\"');

    return `  scene${idx + 1}
    number = ${idx + 1}
    time = ${s.startTime || '00:00'} - ${s.endTime || '00:00'}
    group = ${s.groupName || 'Scene'}
    duration = ${s.duration || 4}s
    lyric = ${cleanLyric}
    description = ${cleanDesc}
    imagePrompt = ${cleanImagePrompt}
    soraPrompt = ${cleanSoraPrompt}
`;
  }).join('\n');

  return header + sceneEntries;
}
