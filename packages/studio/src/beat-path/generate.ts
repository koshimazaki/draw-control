/**
 * The Generate data: the models offered, the price limit, the plain message for each of the
 * embed's error codes, the references (a character sheet and an environment image, kept per
 * example on the page, never in the recipe or the script), and the fallback prompt from the
 * shot description. What a model receives is only the guide video, the reference images and
 * the shot description: nothing from the script (coordinates, lock words, amounts).
 */
/**
 * The models offered (the embed's model keys); names come from the embed's offeredModels() when it is installed.
 * `seconds`: the whole-second lengths each takes (the embed's spec: duration and its guide-video cap).
 */
/**
 * `promptMax`: the longest prompt each takes, characters (Runware's schema; Seedance's own guide says 10,000, below
 * its schema's 50,000, so the guide's is used). `timed`: the time syntax its prompting guide documents (docs/models.md).
 */
export const isRecordedModel = (id: string) => id === "flux-3.1-video" || id === "happywan";
export const MODELS = [
  { id: "kling-4", label: "Kling 4.0", seconds: { min: 3, max: 30 }, promptMax: 26_000, timed: "plain" },
  { id: "kling-4.5-preview", label: "Kling V4.5 Preview", seconds: { min: 3, max: 30 }, promptMax: 26_000, timed: "plain" },
  { id: "seedance-2.5", label: "Seedance 2.5", seconds: { min: 4, max: 30 }, promptMax: 10_000, timed: "brackets" },
  { id: "h3", label: "MiniMax H3", seconds: { min: 4, max: 15 }, promptMax: 7_000, timed: "plain" },
  { id: "flux-3.1-video", label: "FLUX 3.1 Video", seconds: { min: 5, max: 20 }, promptMax: 32_768, timed: "plain" },
  { id: "happywan", label: "HappyWan", seconds: { min: 2, max: 45 }, promptMax: 25_000, timed: "plain" },
] as const;

/**
 * Kling V4.5 Preview. It takes no guide video and no reference images (Runware refused Kling 4.0's form at once,
 * 14 Dec 2026: "Parameter 'inputs.referenceImages' is not supported by this model."). It takes one frame image and
 * words, so a run is two tasks of the page's own (kling-run.ts): a `draftResolution` draft from the Environment image
 * as the first or last frame (examples.ts `environmentFrame`) and the drawn movement in words (kling-prompt.ts), then
 * that draft rendered at `resolution` from its `outputs.draftId`. `usdPerSecond`: the listed rate of each step.
 * In our runs a draft took 82 to 103 s and a render 123 to 389 s; the page watches for `watchMinutes` before it says
 * the run is taking long. `?kling=<model ID>` in the page's address sends another ID. Its name on the page,
 * "Kling V4.5 Preview", is the model's production name (confirmed by Runware, 14 Dec 2026).
 */
export const KLING_NEXT = { id: "kling-4.5-preview", to: "klingai:kling-video@4.5-preview", draftResolution: "480p", resolution: "1080p", usdPerSecond: { draft: 0.066, render: 0.246 }, watchMinutes: 90 } as const;
/** A Runware model ID (source:name@version), bounded: the only form `?kling=` may put on a task. */
const AIR_ID = /^[a-z0-9][a-z0-9-]{0,40}:[a-z0-9][a-z0-9._-]{0,60}@[a-z0-9][a-z0-9._-]{0,30}$/i;
/** The model ID Kling V4.5 Preview runs go to: `?kling=` in an address when it reads as a model ID, else the published one. */
export function klingNextId(search: string): string {
  const v = (new URLSearchParams(search).get("kling") ?? "").trim();
  return AIR_ID.test(v) ? v : KLING_NEXT.to;
}
export const KLING_NEXT_ID = klingNextId(typeof location === "undefined" ? "" : location.search);
/** A Kling V4.5 Preview run's listed price, USD: the draft and the render, `seconds` long each. */
export const klingNextUsd = (seconds: number) => seconds * (KLING_NEXT.usdPerSecond.draft + KLING_NEXT.usdPerSecond.render);

/** A warning when the composed prompt is longer than `model` takes (shown in the cost dialog), else null. */
export function promptWarning(model: ModelId, prompt: string): string | null {
  const m = MODELS.find(x => x.id === model)!;
  return prompt.length > m.promptMax ? `The prompt is ${prompt.length} characters; ${m.label} takes up to ${m.promptMax}, so it may be refused or cut: shorten the shot fields.` : null;
}
export type ModelId = (typeof MODELS)[number]["id"];

/** Why `model` cannot take a clip of `clip` seconds (with the models that can), or null when it can. */
export function clipRefusal(model: ModelId, clip: number): string | null {
  const m = MODELS.find(x => x.id === model)!, { min, max } = m.seconds;
  if (clip >= min && clip <= max) return null;
  // A model the page cannot be sure will run (a recorded one, or Kling V4.5 Preview on trial) is never the suggestion.
  const others = MODELS.filter(x => x.id !== model && !isRecordedModel(x.id) && x.id !== KLING_NEXT.id && clip >= x.seconds.min && clip <= x.seconds.max).map(x => x.label);
  return `${m.label} takes ${min} to ${max} s; this clip is ${clip} s. Set the clip to ${clip > max ? max : min} s in Settings${others.length ? `, or pick ${others.join(" or ")}` : ""}.`;
}

/** The most one generation may cost, USD: an estimate above it is refused before anything is sent. */
export const MAX_PRICE = 10;

/** A plain message for each of the embed's error codes. */
export const ERROR_MESSAGES: Record<string, string> = {
  "bad-bundle": "The guide bundle could not be read. Export it again and retry.",
  refused: "This model cannot take one of the inputs",
  "over-price": `The estimate is above the ${MAX_PRICE} USD limit, so nothing was sent.`,
  "no-estimate": "No price estimate came back, so nothing was sent.",
  "not-confirmed": "Cancelled: nothing was sent.",
  "invalid-key": "The Runware key was refused. Check it in the key panel.",
  timeout: "The model is taking long: the task is still running and may still finish (it was not sent twice).",
  aborted: "Stopped. Nothing was submitted.",
  provider: "Runware reported a problem with this request",
};

/** What the embed throws (its GenerateError): a code, its own message, and the task id once the task was submitted. */
export type RunError = { code?: string; message: string; taskUUID?: string };

/**
 * The words for a failed or stopped run. Once a task was submitted (the error carries its id) a
 * Stop or a timeout does not end it on Runware's side: it may still finish and be billed, and it
 * shows up in Runs when it does, so the reader is told so and not to send it again.
 * `plain` overrides the message for a code (the image panel's own price-limit wording).
 */
export function runErrorText(err: RunError, plain: Partial<Record<string, string>> = {}): string {
  const id = err.taskUUID ? String(err.taskUUID) : "";
  const submitted = id ? ` It was already submitted (task ${id.slice(0, 8)}), so it may still finish and be billed; it will appear in Runs. Do not generate again unless you want a second run.` : "";
  if (err.code === "aborted") return id ? `Stopped watching.${submitted}` : "Stopped. Nothing was submitted.";
  if (err.code === "timeout") return id ? `The model is taking long.${submitted}` : ERROR_MESSAGES.timeout;
  const text = err.code ? plain[err.code] ?? ERROR_MESSAGES[err.code] ?? err.message : err.message;
  return err.code === "refused" || err.code === "provider" ? `${text}: ${err.message}` : text;
}

export type References = { character?: Blob; environment?: Blob };

/** The prompt from the shot description (used until the embed is installed): subject, environment, action, legend. */
export function composePrompt(shot: { subject: string; environment: string; action: string }, legend: string): string {
  const parts = [shot.subject, shot.environment, shot.action].map(s => s.trim()).filter(Boolean);
  return `${parts.join(". ")}${parts.length ? ". " : ""}${legend}.`;
}
