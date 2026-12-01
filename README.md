# 🎬 AudioArc — AI Filmmaking & Music Video Storyboard Studio

> Transform audio tracks, lyrics, and creative visions into fully synchronized, shot-by-shot cinematic storyboards and multi-track animatics.

# AudioArc: AI Filmmaking Assistant (Pollinations Edition)

> Transform audio tracks, lyrics, and creative visions into fully synchronized, shot-by-shot cinematic storyboards and multi-track animatics — powered out-of-the-box by **Pollinations.ai** with zero API keys required.

## 🌸 Pollinations.ai Native Integration
* **🚀 Kaggle Free Super-GPU Video Studio (NEW!)**: Export a pre-loaded Jupyter Notebook (`.ipynb`) straight from AudioArc (or grab [`kaggle/AudioArc_Kaggle_Video_Studio.ipynb`](kaggle/AudioArc_Kaggle_Video_Studio.ipynb)) to render real AI video clips & a stitched Master MP4 on **Kaggle's FREE 30 hrs/week NVIDIA T4 x2 / P100 GPUs** using **LTX-Video 0.9.5**, **LTX-Video Classic**, **Wan 2.1 1.3B**, **CogVideoX-2B**, **AnimateDiff SD1.5**, **ZeroScope v2**, and **SVD-XT (I2V)**.
* **Zero Setup Text AI**: Powered by `gen.pollinations.ai/v1` and `text.pollinations.ai` for generating scene shotlists, visual prompts, and cinematic scripts.
* **Instant Free Storyboard Images**: Uses `image.pollinations.ai` to synthesize 1280x720 cinematic 16:9 storyboard keyframes for every scene.
* **No API Key Required**: Enjoy uninhibited prompt generation and storyboard art right away, with optional API key support for elevated throughput.
* **Multi-Provider Support**: Seamlessly switch between Pollinations, Google Gemini, OpenAI, Ollama (local), LM Studio, and OpenRouter whenever you want.

## 🎬 What's New in v1.4.0

### 📖 Master Production Bible PDF & Shot Log
- **Comprehensive Production Bible**: Generates a 19+ page master production PDF containing the Director's Treatment, Lookbook aesthetic & creative influences, complete Cast & Character visual continuity bible (with reference portraits, handles, and scene appearances), full source lyrics, formatted Hollywood production screenplay, and the master shot schedule with detailed scene-by-scene prompts.
- **Shot Log Matrix**: Integrated shot inspection matrix (`ShotLogView`) for auditing cinematic camera moves, color grades, character tags, and timing across all scenes.
- **One-Click Bundle Export**: Every Project ZIP download now automatically compiles and embeds `master_production_notes.pdf` alongside your shotlists, prompt files, and synced lyrics.
- **Color Grading Persistence**: Native color grade metadata (`AppliedColorGradeMeta`) tracking across all storyboard scenes with instant clearing or switching.

## 🎬 What's New in v1.3.0

### 🎵 Synchronized .lrc Lyric Sheet Exports
- **Lyric Visualizer Ready**: Automatically generates standard `.lrc` timestamped lyric sheets (`[mm:ss.xx]`) synced to scene start times and durations.
- **Project ZIP Inclusion**: Every Project ZIP download now bundles `lyrics.lrc` alongside your shotlist and prompts.
- **Direct Download**: Export a standalone `.lrc` file anytime from the **Export Suite & Shotlist Manager**.
- **Metadata Support**: Includes title, artist, soundtrack, and length tags, with automatic section and instrumental markers.

### 🪄 Wunderbar! Free AI Prompt Variations & Slideshow (Perchance)
- **Perchance AI Companion**: Direct support for the [Wunderbar! AI Generator](https://perchance.org/aa-wunderbar) (mirror: [perchance.org/audio-arc](https://perchance.org/audio-arc)).
- **Prompt Batching**: Copy-paste your exported `image_prompts.txt`, `video_prompts.txt`, `sora_prompts.txt`, or `master_shotlist.txt` directly into Wunderbar! to test **4 distinct AI style variations** or build a free slideshow video.
- **Built-in Guide**: Project ZIP exports now package `wunderbar_info.txt` with instructions, syntax tips, and quick links.
- **One-Click Launch**: Added a quick-launcher banner and download button directly inside the Export Suite modal, plus links in the footer AI Ecosystem.

### 🔀 Adjacent Scene Merging
- **1-Click Merge**: Join any two adjacent storyboard scenes into a single, cohesive cinematic shot.
- **Preserved Continuity**: Combines scene descriptions, lyrics, and voiceovers while retaining the primary visual identity of the leading scene.
- **Seamless Timing**: Automatically sums both scene durations and recalculates downstream timeline start/end timestamps without drift.
- **Multiple Access Points**:
  - Interactive hover pills between scene cards (`Merge Scenes X & Y`).
  - Scene card header action button.
  - Multi-select batch action toolbar.

### 🎨 AI Style Refiner
- **Batch Aesthetics**: Transform the look and feel of your entire project or selected scenes with cinematic themes (Cyberpunk, 16mm Vintage Grain, Film Noir, Anime Aesthetic, Hyperreal 8K, etc.).
- **Fine-Grained Intensity**: Dial in the blend percentage to subtly color-grade prompts or completely re-imagine the visual tone.

### 🥁 Audio Beat Detection & Rhythm Snapping
- **Transient Peak Detection**: Analyze uploaded audio tracks with Web Audio API to detect high-energy peaks, drops, and rhythmic accents.
- **Snap to Beats**: Automatically adjust scene cut points to hit key musical beats.

### 👤 Casting & Character Continuity Lock
- **Visual References**: Define characters and locations with custom descriptors or AI-analyzed reference images.
- **Batch Propagation**: Inject character descriptions and visual anchors across multiple selected scenes in a single click.

### 📦 Export & Workflow Suite
- **Complete ZIP Archive**: Backs up `project_data.json`, master shotlists, image prompts, video prompts, Sora prompts, screenplay, ComfyUI batch files, synchronized `.lrc` lyrics, and Wunderbar guide.
- **ComfyUI Pipeline**: Batch prompts optimized for the ComfyUI *Inspire Pack* (`comfy_image_batch.txt`, `comfy_video_batch.txt`).
- **Interactive Animatic Recorder**: Render a live-recorded browser video preview of your storyboard synced with audio.
- **PDF Shotlist**: Generate printable, production-ready PDF storyboards.

![License](https://img.shields.io/badge/license-MIT-blue.svg)
![React](https://img.shields.io/badge/React-18-61dafb.svg)
![TypeScript](https://img.shields.io/badge/TypeScript-5.0-3178c6.svg)
![Vite](https://img.shields.io/badge/Vite-5.0-646cff.svg)

[![Made with pollinations.ai](https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg)](https://pollinations.ai/?ref=badge)
