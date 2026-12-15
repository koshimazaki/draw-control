/**
 * Kling V4.5 Preview on the page (generate.ts KLING_NEXT): the prompt it gets (kling-prompt.ts, from the
 * shot fields and the drawn camera in seconds), the refusal when the Environment image is missing (it is the
 * only image the model takes), the cost question's words, and the run itself (kling-run.ts: a 480p draft,
 * then the 1080p render, one click). Split from page-generate.ts, which keeps the run button, the pane and
 * the result handling shared with every other model.
 */
import { timedLines } from "@motion-studio/core";
import type { Page } from "./page";
import { environmentFrame } from "./examples";
import { klingFramePrompt, type FrameEnd } from "./kling-prompt";
import { runKlingNext, type KlingFetch, type KlingPoll, type KlingResult } from "./kling-run";
import { KLING_NEXT, KLING_NEXT_ID, MAX_PRICE, klingNextUsd } from "./generate";

/** The prompt for a slot as the page stands (the shot fields, the drawn camera in seconds, the frame's end). */
export function klingPrompt(p: Page, slot: string): string {
  let timed: ReturnType<typeof timedLines> = [];
  try { timed = timedLines(p.recipe, { bands: p.drive?.bands, seconds: p.state.clip }); } catch { /* a shot that did not build: the fields alone */ }
  return klingFramePrompt({ shot: p.state.shot, timed, frame: environmentFrame(slot) });
}

/** Why a run cannot start before anything is spent: no Environment image (the model's only image), or a price over the limit. Null when it can. */
export function klingRefusal(environment: Blob | undefined, seconds: number, slot: string): string | null {
  if (!environment) return `Kling V4.5 Preview ${environmentFrame(slot) === "first" ? "starts from" : "ends on"} the Environment image, because it takes no guide video: add one in the Environment drop first.`;
  if (klingNextUsd(seconds) > MAX_PRICE) return `About ${klingNextUsd(seconds).toFixed(2)} USD for ${seconds} s is above the ${MAX_PRICE} USD limit, so nothing was sent.`;
  return null;
}

/** The cost question's text: the listed price of both steps, what is sent and what is not, how long it took us, and the watching. */
export function klingQuestion(seconds: number, frame: FrameEnd): string {
  const { draft, render } = KLING_NEXT.usdPerSecond;
  return `About ${klingNextUsd(seconds).toFixed(2)} USD on Kling V4.5 Preview at its listed rates (limit ${MAX_PRICE} USD): a ${KLING_NEXT.draftResolution} draft at ${draft} USD per second, then that draft rendered at ${KLING_NEXT.resolution} at ${render} USD per second, ${seconds} s each. `
    + `It sends only the Environment image, as the ${frame} frame, and a written description of the drawn movement: this model takes no guide video or reference images, so the guide video and the Character image are not sent. `
    + `It goes to ${KLING_NEXT_ID}. In our runs it took about 4 to 8 minutes: keep this tab open. Stop only stops the watching, and the result also lands in Runs.`;
}

type Deps = {
  p: Page;
  slot: string;
  environment: Blob;
  key: string;
  signal: AbortSignal;
  /** The page's fetch for the run, named for Runs (`name`: the draft and the render apart). */
  fetch(name: string): KlingFetch;
  label: string;
  ask(text: string): Promise<boolean>;
  progress(message: string, fraction: number): void;
  local: boolean;
};

/** Ask, then send the draft and the render. Null when the question was declined (nothing was sent). */
export async function runKlingFromPage(d: Deps): Promise<KlingResult | null> {
  const seconds = d.p.state.clip, frame = environmentFrame(d.slot), prompt = klingPrompt(d.p, d.slot);
  if (!await d.ask(klingQuestion(seconds, frame))) return null;
  const draftFetch = d.fetch(`${d.label} · ${KLING_NEXT.draftResolution} draft`), renderFetch = d.fetch(d.label);
  const share = { upload: 0.45, draft: 0.5, render: 0.75 } as const;
  const poll: KlingPoll = d.local ? { initialDelayMs: 100, intervalMs: 100, maxIntervalMs: 200 } : { timeoutMs: KLING_NEXT.watchMinutes * 60_000 };
  return runKlingNext({
    fetch: step => (step === "render" ? renderFetch : draftFetch),
    key: d.key, model: KLING_NEXT_ID, image: d.environment, frame, prompt, seconds, signal: d.signal, poll,
    onStep: (step, message) => d.progress(message, share[step]),
  });
}
