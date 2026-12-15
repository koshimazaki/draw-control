/**
 * A Kling V4.5 Preview run (generate.ts KLING_NEXT), sent by the page itself: the embed's generateFromGuide
 * plans every run around a guide video, which this model refuses. Three steps on Runware's API:
 *
 *   1. the Environment image stored with `mediaStorage` (its UUID becomes the frame image);
 *   2. the draft: `videoInference` at 480p, the frame image first or last, the prompt, the clip's seconds;
 *   3. the render: `videoInference` at 1080p from the draft's `outputs.draftId`, nothing else.
 *
 * Each task is polled with `getResponse` and its own taskUUID, never sent twice. The fetch is the page's
 * (wrapped by the run log, or the local fake provider), so every task id is written down before it leaves.
 * The key goes only in the Authorization header and is never logged or kept. A Stop ends the watching at once,
 * the error carrying the submitted task's id (generate.ts runErrorText says it may still finish and be billed).
 */
import { RUNWARE_API } from "./run-log";
import { FRAME_ENDS, type FrameEnd } from "./kling-prompt";

export type KlingFetch = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
export type KlingStep = "upload" | "draft" | "render";
export type KlingPoll = { initialDelayMs?: number; intervalMs?: number; maxIntervalMs?: number; timeoutMs?: number };
export type KlingRun = {
  /** The fetch for a step (the page names the draft and the render apart in Runs). */
  fetch(step: KlingStep): KlingFetch;
  key: string;
  model: string;
  image: Blob;
  frame: FrameEnd;
  prompt: string;
  seconds: number;
  signal: AbortSignal;
  onStep?(step: KlingStep, message: string): void;
  poll?: KlingPoll;
  sleep?(ms: number, signal: AbortSignal): Promise<void>;
  uuid?(): string;
};
export type KlingResult = { videoURL: string; costUsd: number | null; draftCostUsd: number | null; draftOnly: boolean; taskUUID: string; draftTaskUUID: string };

const KEY = /^[\x21-\x7e]{16,512}$/;
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
export const MAX_FRAME_BYTES = 30 * 1024 * 1024;
export const PROMPT_LIMITS = { min: 1, max: 52_000 } as const;
export const DURATION_LIMITS = { min: 3, max: 45 } as const;

/** An error the page's runErrorText reads: a code, a message, and the task id once one was submitted. */
export class KlingError extends Error {
  constructor(public code: string, message: string, public taskUUID?: string) { super(message); this.name = "KlingError"; }
}

/** Why these inputs cannot be sent (type, length, format), or null. Checked before anything leaves the page. */
export function klingInputProblem(o: { image: unknown; frame: unknown; prompt: unknown; seconds: unknown; model: unknown }): string | null {
  if (!(o.image instanceof Blob)) return "The Environment image could not be read.";
  if (!IMAGE_TYPES.includes(o.image.type)) return `The Environment image must be PNG, JPEG or WebP; it is ${o.image.type || "of an unknown type"}.`;
  if (o.image.size > MAX_FRAME_BYTES) return "The Environment image is over 30 MB.";
  if (typeof o.frame !== "string" || !FRAME_ENDS.includes(o.frame as FrameEnd)) return "The frame must be first or last.";
  if (typeof o.prompt !== "string" || o.prompt.trim().length < PROMPT_LIMITS.min || o.prompt.length > PROMPT_LIMITS.max) return `The prompt must be 1 to ${PROMPT_LIMITS.max} characters.`;
  if (typeof o.seconds !== "number" || !Number.isInteger(o.seconds) || o.seconds < DURATION_LIMITS.min || o.seconds > DURATION_LIMITS.max) return `The clip must be a whole number of seconds, ${DURATION_LIMITS.min} to ${DURATION_LIMITS.max}.`;
  if (typeof o.model !== "string" || !/^[a-z0-9][a-z0-9-]*:[a-z0-9][a-z0-9._-]*@[a-z0-9][a-z0-9._-]*$/i.test(o.model)) return "The model ID is not a Runware model ID.";
  return null;
}

/** The draft task: 480p, one frame image, the prompt and the seconds. No reference images or video, no width or height. */
export function draftTask(o: { taskUUID: string; model: string; prompt: string; seconds: number; image: string; frame: FrameEnd }) {
  return {
    taskType: "videoInference", taskUUID: o.taskUUID, model: o.model, positivePrompt: o.prompt, duration: o.seconds, resolution: "480p",
    inputs: { frameImages: [{ image: o.image, frame: o.frame }] }, deliveryMethod: "async", includeCost: true,
  };
}
/** The render task: the draft at 1080p from its draft ID, nothing else (no prompt, no duration, no frame). */
export function renderTask(o: { taskUUID: string; model: string; draftId: string }) {
  return { taskType: "videoInference", taskUUID: o.taskUUID, model: o.model, resolution: "1080p", inputs: { draftId: o.draftId }, deliveryMethod: "async", includeCost: true };
}

type Row = { taskUUID?: unknown; status?: unknown; videoURL?: unknown; cost?: unknown; outputs?: { draftId?: unknown }; error?: { code?: unknown; message?: unknown } };
type Body = { data?: Row[]; errors?: { taskUUID?: unknown; code?: unknown; message?: unknown }[] };
const money = (v: unknown) => { const n = typeof v === "string" ? Number(v) : v; return typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : null; };

/** What a getResponse answer says about one task: done (link, cost, draft ID), failed (why), or still going. */
export function readTask(taskUUID: string, body: unknown): { state: "done"; videoURL: string; cost: number | null; draftId: string | null } | { state: "failed"; message: string } | { state: "processing" } {
  const b = (body ?? {}) as Body;
  const err = (Array.isArray(b.errors) ? b.errors : []).find(e => !e.taskUUID || e.taskUUID === taskUUID);
  if (err) return { state: "failed", message: `${String(err.code ?? "error")}: ${String(err.message ?? "Runware reported an error")}` };
  const rows = (Array.isArray(b.data) ? b.data : []).filter(r => r.taskUUID === taskUUID);
  const ok = rows.find(r => typeof r.videoURL === "string" && /^https?:|^blob:/.test(r.videoURL));
  if (ok) {
    const id = ok.outputs?.draftId;
    return { state: "done", videoURL: ok.videoURL as string, cost: money(ok.cost), draftId: typeof id === "string" && id.trim() && id.length <= 200 ? id : null };
  }
  const bad = rows.find(r => r.status === "error");
  if (bad) return { state: "failed", message: String(bad.error?.message ?? "Task failed") };
  return { state: "processing" };
}

const pause = (ms: number, signal: AbortSignal) => new Promise<void>(resolve => {
  if (signal.aborted) { resolve(); return; }
  const t = setTimeout(done, ms);
  function done() { clearTimeout(t); signal.removeEventListener("abort", done); resolve(); }
  signal.addEventListener("abort", done, { once: true });
});

async function toDataUri(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${blob.type};base64,${btoa(bin)}`;
}

/** The draft, then its 1080p render. Throws a KlingError (code as generate.ts ERROR_MESSAGES) on a refusal, a Stop or a long wait. */
export async function runKlingNext(o: KlingRun): Promise<KlingResult> {
  const problem = klingInputProblem(o);
  if (problem) throw new KlingError("refused", problem);
  if (!KEY.test(o.key)) throw new KlingError("invalid-key", "Connect a Runware API key first (16-512 characters, no spaces).");
  const sleep = o.sleep ?? pause, uuid = o.uuid ?? (() => globalThis.crypto.randomUUID());
  const poll = { initialDelayMs: 5_000, intervalMs: 5_000, maxIntervalMs: 20_000, timeoutMs: 90 * 60_000, ...o.poll };
  const started = Date.now();
  const stopped = (id?: string) => new KlingError("aborted", id ? "Stopped watching." : "Stopped. Nothing was submitted.", id);
  const post = async (step: KlingStep, tasks: unknown[], id?: string): Promise<Body> => {
    if (o.signal.aborted) throw stopped(id);
    let res;
    try {
      res = await o.fetch(step)(RUNWARE_API, { method: "POST", headers: { Authorization: `Bearer ${o.key}`, "Content-Type": "application/json" }, body: JSON.stringify(tasks), signal: o.signal });
    } catch (e) {
      if (o.signal.aborted) throw stopped(id);
      throw new KlingError("provider", `Could not reach Runware (${String((e as Error)?.message ?? e).split(o.key).join("[key]")})`, id);
    }
    const body = (await res.json().catch(() => ({}))) as Body;
    if (res.status === 401 || res.status === 403) throw new KlingError("invalid-key", "The key was refused.", id);
    if (!res.ok && !(Array.isArray(body.data) && body.data.length)) {
      const errs = (Array.isArray(body.errors) ? body.errors : []).map(e => `${String(e.code ?? "error")}: ${String(e.message ?? "")}`).join("; ");
      throw new KlingError("provider", (errs || `Runware returned HTTP ${res.status}`).split(o.key).join("[key]"), id);
    }
    return body;
  };
  /** Send one video task and watch it to its end. */
  const run = async (step: "draft" | "render", task: { taskUUID: string }) => {
    const id = task.taskUUID, body = await post(step, [task]);
    const refused = (Array.isArray(body.errors) ? body.errors : []).find(e => !e.taskUUID || e.taskUUID === id);
    if (refused) throw new KlingError("provider", `${String(refused.code ?? "error")}: ${String(refused.message ?? "")}`);
    let wait = poll.intervalMs;
    await sleep(poll.initialDelayMs, o.signal);
    for (;;) {
      if (o.signal.aborted) throw stopped(id);
      const r = readTask(id, await post(step, [{ taskType: "getResponse", taskUUID: id }], id));
      if (r.state === "done") return r;
      if (r.state === "failed") throw new KlingError("provider", r.message, id);
      if (Date.now() - started > poll.timeoutMs) throw new KlingError("timeout", `Still running after ${Math.round(poll.timeoutMs / 60_000)} min.`, id);
      await sleep(wait, o.signal);
      wait = Math.min(poll.maxIntervalMs, Math.round(wait * 1.5));
    }
  };

  o.onStep?.("upload", "Sending the Environment image…");
  const uploadId = uuid();
  const stored = await post("upload", [{ taskType: "mediaStorage", taskUUID: uploadId, operation: "upload", media: await toDataUri(o.image) }]);
  const mediaUUID = (stored.data ?? []).find(r => r.taskUUID === uploadId) as { mediaUUID?: unknown } | undefined;
  if (typeof mediaUUID?.mediaUUID !== "string" || !mediaUUID.mediaUUID) throw new KlingError("provider", "Runware did not store the Environment image.");

  o.onStep?.("draft", "Draft at 480p…");
  const draftUUID = uuid();
  const draft = await run("draft", draftTask({ taskUUID: draftUUID, model: o.model, prompt: o.prompt, seconds: o.seconds, image: mediaUUID.mediaUUID, frame: o.frame }));
  if (!draft.draftId) return { videoURL: draft.videoURL, costUsd: draft.cost, draftCostUsd: draft.cost, draftOnly: true, taskUUID: draftUUID, draftTaskUUID: draftUUID };

  // Stopped once the draft was in: the render is not sent, and the draft (billed) is in Runs.
  if (o.signal.aborted) throw stopped(draftUUID);
  o.onStep?.("render", "Rendering at 1080p…");
  const renderUUID = uuid();
  const render = await run("render", renderTask({ taskUUID: renderUUID, model: o.model, draftId: draft.draftId }));
  const costUsd = draft.cost === null && render.cost === null ? null : (draft.cost ?? 0) + (render.cost ?? 0);
  return { videoURL: render.videoURL, costUsd, draftCostUsd: draft.cost, draftOnly: false, taskUUID: renderUUID, draftTaskUUID: draftUUID };
}
