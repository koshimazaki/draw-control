/**
 * The Gallery: one full-width row per example, everything in one go, left to right: a map
 * thumbnail of both paths and the blocks, the guide clip (rendered in the browser from the
 * example the first time the row comes into view, in a hidden viewport of its own), the
 * reference images (placeholders when none), the shot description and composed prompt (two
 * lines, click to expand), then one output tile per model ("No clip yet" until a run). All
 * the row's video runs on one playhead with the example's music. "Load into the editor"
 * loads it. Runs added by the visitor form an extra row, "Your runs". Never empty: paths and
 * guides show before any model clip exists.
 */
import { analyseSamples, buildDrive, clipBeats, frameAt, placeLandmarks, planCamera, secondsAtBeat, GROOVES } from "@motion-studio/core";
import { createGlider } from "../characters/glider";
import { exportBundle } from "../export/bundle";
import { GRID_LOOKS } from "../ground-grid";
import { Viewport } from "../viewport";
import { librarySlot, slotLabel } from "./library-slot";
import { EXAMPLES, exampleState } from "./examples";
import { exampleMusic, musicIdentity } from "./example-music";
import { composePrompt, KLING_NEXT, MODELS } from "./generate";
import { beatPathRecipe, exportRange, type TrackInfo } from "./recipe-map";
import { fitLanes, legendFor } from "./script";
import { TRACKS } from "./tracks";
import { PLAY_GLYPH } from "./ui/glyph";
import { icon } from "./ui/icons";
import type { Ref } from "./ref-store";
import { corsVideoFrame, readableVideo, videoFrame, type RefGetter } from "./page-refs";
import { applyStep, followStep, playLocal } from "./result-sync";
import { CLIP_HOST, loadPublishedAll, mainClips, refsFor, subjectRows, type Published, type PublishedRun } from "./published";

/** A run added to the gallery: a clip (video), or a still made for a reference (image, with its cost and the drop it was for). */
export type Run = { slot: string; model: string; modelName: string; url: string; prompt: string; kind?: "video" | "image"; costUsd?: number | null; for?: "character" | "environment"; blob?: Blob | null };
type Media = { guide: string; audio: string } | null;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

/** An example's recipe on its own music (its file or the synth groove, analysed here, as the page does). */
export function exampleRecipe(i: number) {
  // Worked out once per example (its script and its music never change): every Gallery redraw asks for it,
  // and analysing the track again each time made a redraw heavy. A failure is not kept, so it is tried again.
  let made = recipes.get(i);
  if (!made) { made = buildExampleRecipe(i); recipes.set(i, made); made.catch(() => recipes.delete(i)); }
  return made;
}
const recipes = new Map<number, ReturnType<typeof buildExampleRecipe>>();
async function buildExampleRecipe(i: number) {
  const id = EXAMPLES[i].id, t = TRACKS[id], music = await exampleMusic(id);
  const f = analyseSamples(music.channels, music.sampleRate);
  const drive = buildDrive(f, 24, Math.ceil(f.lengthSeconds * 24) + 1);
  // The file's grid only with the file: the fallback groove goes out under its own name and its own tempo, as in the editor.
  const grid = music.fromFile ? t.grid : undefined, named = musicIdentity(id, music.fromFile);
  const info: TrackInfo = { name: named.name, licence: named.licence, bpm: grid?.bpm ?? f.estimatedBpm ?? GROOVES[t.groove].bpm, offsetSeconds: grid?.offsetSeconds ?? f.estimatedOffsetSeconds, lengthSeconds: f.lengthSeconds };
  // The lanes fit the clip at this tempo, as the editor fits them on loading a track (on the fallback groove's tempo, more beats).
  const base = exampleState(i), s = fitLanes(base, clipBeats(base.clip, info.bpm));
  return { s, recipe: beatPathRecipe(s, info, { drive, bands: drive.bands }), drive, music };
}

/** A static map of both paths and the blocks, fitted to them; drawn once the example's music is analysed. */
function thumbnail(i: number): HTMLCanvasElement {
  const c = el("canvas", "row-map");
  c.width = 320; c.height = 200;
  void exampleRecipe(i).then(({ recipe, drive }) => drawThumbnail(c, recipe, drive)).catch(() => {});
  return c;
}

function drawThumbnail(c: HTMLCanvasElement, recipe: Awaited<ReturnType<typeof exampleRecipe>>["recipe"], drive: Awaited<ReturnType<typeof exampleRecipe>>["drive"]) {
  const g = c.getContext("2d")!, frames = Math.ceil((secondsAtBeat(recipe.beatGrid, recipe.durationBeats)) * 24), plan = planCamera(recipe, drive, frames + 2);
  const floor: [number, number][] = [], cam: [number, number][] = [];
  for (let n = 0; n < frames; n += 2) { const r = frameAt(recipe, n, drive).root, p = plan.samples[n].position; floor.push([r.x, r.z]); cam.push([p[0], p[2]]); }
  const boxes = placeLandmarks(recipe, plan, drive);
  const all = [...floor, ...cam, ...boxes.flatMap(b => [[b.x - b.w / 2, b.z - b.d / 2], [b.x + b.w / 2, b.z + b.d / 2]] as [number, number][])];
  const xs = all.map(p => p[0]), zs = all.map(p => p[1]), x0 = Math.min(...xs) - 2, x1 = Math.max(...xs) + 2, z0 = Math.min(...zs) - 2, z1 = Math.max(...zs) + 2;
  const k = Math.min(c.width / (x1 - x0), c.height / (z1 - z0)), ox = (c.width - (x1 - x0) * k) / 2, oz = (c.height - (z1 - z0) * k) / 2;
  const at = (x: number, z: number): [number, number] => [ox + (x - x0) * k, oz + (z - z0) * k];
  const css = getComputedStyle(document.documentElement), tok = (n: string, f: string) => css.getPropertyValue(n).trim() || f;
  g.fillStyle = tok("--map-bg", "#16181b"); g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = tok("--map-text", "#6f747c"); g.globalAlpha = 0.35;
  for (const b of boxes) { const [a, bb] = at(b.x - b.w / 2, b.z - b.d / 2); g.fillRect(a, bb, b.w * k, b.d * k); }
  g.globalAlpha = 1;
  const line = (pts: [number, number][], colour: string, w: number) => { g.strokeStyle = colour; g.lineWidth = w; g.beginPath(); pts.forEach(([x, z], j) => { const [px, py] = at(x, z); if (j) g.lineTo(px, py); else g.moveTo(px, py); }); g.stroke(); };
  line(cam, tok("--map-camera", "#6cc4ff"), 1.5);
  line(floor, tok("--map-subject", "#ff8a3d"), 2.5);
}

/** Render an example's guide in a hidden viewport of its own (the editor's preview is untouched). */
async function renderGuide(i: number): Promise<Media> {
  if (typeof VideoEncoder === "undefined") return null;
  const { s, recipe, drive, music } = await exampleRecipe(i);
  const host = el("div"); host.style.cssText = "position:fixed;left:-10000px;top:0;width:320px;height:180px";
  document.body.appendChild(host);
  let v: Viewport | null = null;
  try {
    v = new Viewport(host);
    const glider = createGlider();
    glider.setShape(s.figure.shape); glider.setColours(parseInt(s.figure.body.slice(1), 16), parseInt(s.figure.head.slice(1), 16));
    v.setCharacter(glider); v.setShowPaths(false); v.setGrid(true); v.setGridLook(GRID_LOOKS.dark); v.setBackgroundColour(GRID_LOOKS.dark.horizon); v.setExportGrid(true);
    const frames = Math.ceil((secondsAtBeat(recipe.beatGrid, recipe.durationBeats) + 0.3) * 24), plan = planCamera(recipe, drive, frames);
    v.setRig(plan, recipe, drive, frames); v.setView("rig"); v.setLandmarks(placeLandmarks(recipe, plan, drive));
    const audio = new AudioBuffer({ length: music.channels[0].length, numberOfChannels: music.channels.length, sampleRate: music.sampleRate });
    music.channels.forEach((ch, k) => audio.copyToChannel(ch as Float32Array<ArrayBuffer>, k));
    const result = await exportBundle({ recipe, range: exportRange(recipe, s.clip), viewport: v, width: 640, height: 360, audio, drive });
    return { guide: URL.createObjectURL(new Blob([result.contents["guide.mp4"] as BlobPart], { type: "video/mp4" })), audio: URL.createObjectURL(new Blob([result.contents["audio.wav"] as BlobPart], { type: "audio/wav" })) };
  } catch { return null; } finally { v?.dispose(); host.remove(); }
}

/** One row's player: the music is the clock, every video in the row follows it. */
function rowPlayer(row: HTMLElement, audioUrl: string | null, current: () => boolean) {
  const audio = el("audio"); audio.preload = "auto"; if (audioUrl) audio.src = audioUrl;
  row.append(audio);
  const button = el("button", "play-btn quiet"); button.type = "button"; button.setAttribute("aria-label", "Play the row"); button.innerHTML = PLAY_GLYPH;
  button.onclick = () => { if (audio.paused) void audio.play().catch(() => {}); else audio.pause(); };
  audio.onplay = () => button.classList.add("playing"); audio.onpause = () => button.classList.remove("playing");
  // A thin scrub bar under the row's videos, on the row's clock.
  const scrub = el("input", "scrub row-scrub") as HTMLInputElement;
  scrub.type = "range"; scrub.min = "0"; scrub.max = "1"; scrub.step = "0.0001"; scrub.value = "0"; scrub.setAttribute("aria-label", "Time in this row");
  scrub.oninput = () => { if (audio.duration) audio.currentTime = Number(scrub.value) * audio.duration; };
  // The loop ends with the row: a re-rendered gallery stops the old row's music and its frame loop,
  // also when the row was replaced before it was ever on the page (a background tab runs no frames).
  let shown = false;
  const tick = () => {
    if (row.isConnected) shown = true;
    else if (shown || !current()) { audio.pause(); audio.removeAttribute("src"); audio.load(); return; }
    if (audio.duration) { const f = audio.currentTime / audio.duration; scrub.value = String(f); scrub.style.setProperty("--pos", `${f * 100}%`); } for (const v of row.querySelectorAll("video")) { if (v.readyState >= 1) applyStep(v, followStep({ time: v.currentTime, paused: v.paused, duration: v.duration }, { time: audio.currentTime, playing: !audio.paused })); } requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  return { button, audio, scrub, setAudio: (url: string) => { audio.src = url; } };
}

const tile = (label: string, content: HTMLElement | string) => { const t = el("figure", "row-tile"); const cap = el("figcaption", "", label); const body = typeof content === "string" ? el("div", "row-empty muted", content) : content; t.append(body, cap); return t; };
const video = (src: string) => { const v = el("video"); v.muted = true; v.playsInline = true; v.loop = true; void playLocal(v, src); return v; };
/** A published clip streams from its link (metadata first) instead of being downloaded whole before it shows, as playLocal does for a run's result. */
const streamed = (src: string) => { const v = el("video"); v.muted = true; v.playsInline = true; v.loop = true; v.preload = "metadata"; v.src = src; return v; };

export function bindGallery(opts: {
  root: HTMLElement;
  /** Open an example in the editor; `show`: with this model chosen and this subject's published clip beside the preview. */
  load(slot: string, selected: Map<string, string>, shot: PublishedRun["shot"], model?: string): void; refs(slot: string): { character?: Ref; environment?: Ref } | undefined; runs(): Run[];
  /** Give an image's box the "Use as reference" control (page-refs.ts). */
  attach?(host: HTMLElement, get: RefGetter, what: string): void;
  /** The published list, once it has loaded (its clips also fill the editor's output pane, its images the drops). */
  onPublished?(all: Published): void;
}) {
  /** A video tile's current frame as a reference: the page's own blob URLs, and a published clip read through CORS. */
  const frameOf = (v: HTMLVideoElement, of: "guide" | "result", original: string): RefGetter => async () => {
    const src = new URL(v.currentSrc || v.src || original, document.baseURI).href;
    const seconds = v.currentTime;
    let blob = v.isConnected && readableVideo(src) ? await videoFrame(v) : null;
    // A pending gallery redraw can release the displayed decoder while the reference menu is open.
    if (!blob && /^https?:/i.test(src)) blob = await corsVideoFrame(src, seconds);
    return blob ? { blob, source: { kind: "frame", of, seconds } } : null;
  };
  /** An image or video in a box that carries the "Use as reference" control. */
  const box = (media: HTMLElement, get: RefGetter, what: string) => { const b = el("div", "row-media"); b.append(media); opts.attach?.(b, get, what); return b; };
  const guideBox = (src: string) => { const v = video(src); return box(v, frameOf(v, "guide", src), "this frame of the guide"); };
  const runBox = (src: string, stream = false) => { const v = stream ? streamed(src) : video(src); return box(v, frameOf(v, "result", src), "this frame of the clip"); };
  /** Clips published with the build (published.ts), shown until the visitor makes their own; filled in once the list loads. */
  let published: PublishedRun[] = [], publishedRefs: Published["refs"] = {};
  /** A reference image the page itself put in a drop from the published list (page-generate.ts): not the visitor's own. */
  const fromList = (ref: Ref) => ref.source.kind === "gallery" && ref.source.label.startsWith("published with");
  /** A published image in a box: it shows from its link, and "Use as reference" reads it as a file. */
  const publishedImage = (url: string, label: string, what: string) => box(Object.assign(el("img"), { src: url, alt: label, loading: "lazy" as const }),
    async () => { try { const r = await fetch(url); return r.ok ? { blob: await r.blob(), source: { kind: "gallery" as const, label } } : null; } catch { return null; } }, what);
  const selections = new Map<string, string>();
  const lastModel = new Map<string, string>();
  function modelTile(label: string, slot: string, model: string, own: Run | undefined, takes: PublishedRun[]) {
    const key = JSON.stringify([slot, model]);
    if (!own && !takes.length) return tile(label, "No clip yet");
    const figure = el("figure", "row-tile");
    const select = el("select", "take-select");
    select.setAttribute("aria-label", label + " saved takes");
    if (own) select.add(new Option("Your take", own.url));
    for (const [i, take] of takes.entries()) {
      const name = take.takeLabel ?? `Saved clip ${i + 1}`;
      select.add(new Option(take.inComparison ? name + " · in cut" : name, take.url));
    }
    const initial = selections.get(key) ?? own?.url ?? takes.find(take => take.inComparison)?.url;
    if (initial && [...select.options].some(o => o.value === initial)) select.value = initial;
    function show() {
      const url = select.value;
      const take = takes.find(p => p.url === url);
      const previous = figure.querySelector("video");
      if (previous) { previous.pause(); previous.removeAttribute("src"); previous.load(); }
      const mediaBox = runBox(url, !!take);
      const v = mediaBox.querySelector("video")!;
      if (take?.poster) v.poster = take.poster;
      const cap = el("figcaption", "", label);
      const details = [take?.takeLabel, take?.seconds != null ? take.seconds + " s" : "", take?.costUsd != null ? take.costUsd.toFixed(2) + " USD" : ""].filter(Boolean);
      figure.dataset.clipKind = take ? "published" : "own";
      if (take) cap.textContent = label + " · " + (takes.length === 1 ? "1 saved clip" : takes.length + " saved clips");
      cap.title = details.join(" · ");
      const listen = el("a", "link-act", "Play with clip audio");
      listen.href = url; listen.target = "_blank"; listen.rel = "noopener";
      const retry = el("button", "btn quiet clip-retry", "Retry clip");
      retry.type = "button"; retry.hidden = true;
      v.onerror = () => { if (v.isConnected) retry.hidden = false; };
      retry.onclick = () => { retry.hidden = true; v.load(); };
      mediaBox.append(retry);
      figure.replaceChildren(mediaBox, cap);
      if (select.options.length > 1) figure.append(select);
      if (take && details.length) figure.append(el("small", "take-review muted", details.filter(x => x !== take.takeLabel || select.options.length === 1).join(" · ")));
      if (take?.review) figure.append(el("small", "take-review muted", take.review));
      figure.append(listen);
      figure.title = take?.prompt ?? "";
    }
    select.onchange = () => { selections.set(key, select.value); lastModel.set(slot, model); show(); select.focus(); };
    show();
    return figure;
  }
  const media = new Map<number, Media>();
  // These are the archived guides sent to the models. Their embedded tracks keep the original audio offsets.
  for (const [i, example] of EXAMPLES.entries()) {
    if (example.id === "flyer" || example.id === "runner") {
      const guide = `${CLIP_HOST}${example.id}-guide.mp4`;
      media.set(i, { guide, audio: `published/${example.id}-gallery.wav` });
    }
  }
  const jobs = new Map<number, Promise<Media>>();
  let queue: Promise<unknown> = Promise.resolve();
  /** The rows waiting to come into view: a render replaces them, and their observers go with them. */
  const watching = new Set<IntersectionObserver>();
  /** One render per example, ever: a row drawn again while its guide renders waits for the same job. */
  const job = (i: number) => {
    let j = jobs.get(i);
    if (!j) { j = queue.then(() => renderGuide(i)).then(m => { media.set(i, m); return m; }); queue = j; jobs.set(i, j); }
    return j;
  };

  /**
   * An example's row: its path, guide, references, shot and a clip per model. `variant`: the same guide carried by
   * another subject (published.ts): its own images and shot lines, and the published clips made with them.
   */
  function exampleRow(i: number, variant?: { subject: string; clips: PublishedRun[] }): HTMLElement {
    const ex = EXAMPLES[i], s = exampleState(i), row = el("article", "gallery-row panel"), t = TRACKS[ex.id];
    const head = el("header", "row-head"), player = rowPlayer(row, media.get(i)?.audio ?? null, live());
    const open = el("button", "link-act", "Load into the editor"); open.type = "button"; open.insertAdjacentHTML("beforeend", icon("arrow-right"));
    const slot = librarySlot(String(i), variant?.subject);
    open.onclick = () => {
      const selected = new Map<string, string>();
      for (const m of MODELS) {
        const takes = pubs.filter(c => c.model === m.id);
        const url = selections.get(JSON.stringify([slot, m.id])) ?? runs.find(c => c.model === m.id)?.url
          ?? (takes.find(c => c.inComparison) ?? takes[0])?.url;
        if (url) selected.set(m.id, url);
      }
      for (const audio of opts.root.querySelectorAll<HTMLAudioElement>("article > audio")) audio.pause();
      opts.load(slot, selected, variant?.clips.find(c => c.shot)?.shot, lastModel.get(slot));
      window.scrollTo({ top: 0 });
    };
    const badge = el("span", "badge", variant ? variant.subject : s.figure.shape);
    head.append(player.button, el("h3", "", `Example ${i + 1}: ${ex.label}${variant ? ` · ${variant.subject}` : ""}`), badge, el("span", "muted", t.name), open);
    const strip = el("div", "row-strip example-strip");
    strip.append(tile("Path", thumbnail(i)));
    const guide = tile("Guide", media.get(i) ? guideBox(media.get(i)!.guide) : "Rendering the guide…");
    strip.append(guide);
    const r = opts.refs(slot), listed = refsFor({ clips: published, refs: publishedRefs }, ex.id, variant?.clips[0]);
    for (const [k, label] of [["character", "Character"], ["environment", "Environment"]] as const) {
      // The visitor's own image on the example's row (the store releases its URL when it is replaced or cleared); else the published one.
      const ref = r?.[k] && fromList(r[k]) ? undefined : r?.[k], where = `Example ${i + 1}${variant ? ` (${variant.subject})` : ""}, ${label.toLowerCase()}`;
      const img = ref ? box(Object.assign(el("img"), { src: ref.url, alt: label }), async () => ({ blob: ref.blob ?? ref.url, source: { kind: "gallery", label: where } }), `this ${label.toLowerCase()} image`)
        : listed[k] ? publishedImage(listed[k], where, `this ${label.toLowerCase()} image`) : null;
      strip.append(tile(label, img ?? "No image"));
    }
    const shot = variant?.clips[0].shot ?? s.shot;
    const text = el("div", "row-text clamp");
    text.append(el("p", "", [shot.subject, shot.environment, shot.action].filter(Boolean).join(" · ")), el("p", "muted", composePrompt({ ...s.shot, ...shot }, legendFor(s.figure))));
    text.title = "Click to expand"; text.onclick = () => text.classList.toggle("clamp");
    strip.append(tile("Shot", text));
    // The example's own row: the visitor's run for a model, else its published clip. A subject's row: the clips published for it.
    const runs = opts.runs().filter(x => x.slot === slot && x.kind !== "image"), pubs = variant ? variant.clips : mainClips(published, ex.id);
    for (const m of MODELS) {
      const own = runs.find(x => x.model === m.id), takes = pubs.filter(x => x.model === m.id);
      // Kling V4.5 Preview shows where it has a clip (a published one or a run), not as an empty box in every row.
      if (m.id === KLING_NEXT.id && !own && !takes.length) continue;
      strip.append(modelTile(m.label, slot, m.id, own, takes));
    }
    row.append(head, strip, player.scrub);
    if (!media.has(i)) {
      // Render the guide when the row first comes into view, one row at a time.
      const io = new IntersectionObserver(entries => {
        if (!entries.some(e => e.isIntersecting)) return;
        io.disconnect(); watching.delete(io);
        void job(i).then(m => {
          guide.firstElementChild!.replaceWith(m ? guideBox(m.guide) : el("div", "row-empty muted", "The guide renders in Chrome or Edge (WebCodecs)."));
          if (m) player.setAudio(m.audio);
        });
      });
      io.observe(row); watching.add(io);
    }
    return row;
  }

  function runsRow(): HTMLElement | null {
    const runs = opts.runs();
    if (!runs.length) return null;
    const row = el("article", "gallery-row panel"), player = rowPlayer(row, null, live());
    const head = el("header", "row-head"); head.append(player.button, el("h3", "", "Your runs"), el("span", "muted", `${runs.length} added this session`));
    const strip = el("div", "row-strip");
    const where = slotLabel;
    for (const run of runs) {
      if (run.kind === "image") {
        // A still made for a reference: its model, what it cost, the prompt on hover; it can be used as a reference like any image.
        const img = Object.assign(el("img"), { src: run.url, alt: run.prompt });
        const t = tile(`${run.modelName} · ${run.for ?? "image"}${run.costUsd != null ? ` · ${run.costUsd.toFixed(3)} USD` : ""}`, box(img, async () => ({ blob: run.blob ?? run.url, source: { kind: "generated", model: run.modelName, prompt: run.prompt } }), "this image"));
        t.title = run.prompt;
        strip.append(t);
      } else strip.append(tile(`${run.modelName} · ${where(run.slot)}`, runBox(run.url)));
    }
    row.append(head, strip, player.scrub);
    return row;
  }

  /** Each render is a generation; a row's player stops once a newer render has replaced it. */
  let generation = 0;
  const live = () => { const mine = generation; return () => mine === generation; };
  /** Let a video go now (its stream and its decoder), not whenever the collector reaches it: a redraw replaces every row. */
  const release = (v: HTMLVideoElement) => { v.pause(); v.removeAttribute("src"); v.load(); };
  function render() {
    generation++;
    for (const io of watching) io.disconnect();
    watching.clear();
    for (const v of opts.root.querySelectorAll("video")) release(v);
    // Each example's row, then a row for each other subject its guide was published with.
    const rows = EXAMPLES.flatMap((e, i) => [exampleRow(i), ...subjectRows(published, e.id).map(v => exampleRow(i, v))]), own = runsRow();
    opts.root.replaceChildren(...rows, ...(own ? [own] : []));
  }
  render();
  // Redraws asked for in a burst (a run added, images set one after another) become one.
  let due = 0;
  const schedule = () => { if (!due) due = window.setTimeout(() => { due = 0; render(); }, 120); };
  void loadPublishedAll({ examples: EXAMPLES.map(e => e.id), models: MODELS.map(m => m.id) }, document.baseURI).then(all => { if (all.clips.length || Object.keys(all.refs).length) { published = all.clips; publishedRefs = all.refs; render(); } opts.onPublished?.(all); });
  return { render: schedule };
}
