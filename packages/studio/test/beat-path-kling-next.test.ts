/**
 * Kling V4.5 Preview (generate.ts KLING_NEXT, kling-run.ts): the second model on the page, sent in its own
 * form: a 480p draft from the Environment image as the first or last frame, then that draft rendered at 1080p.
 */
import { describe, expect, it } from "vitest";
import { KLING_NEXT, MODELS, clipRefusal, klingNextId, klingNextUsd, runErrorText } from "../src/beat-path/generate";
import { environmentFrame } from "../src/beat-path/examples";
import { fakeFetch } from "../src/beat-path/arena";
import { draftTask, klingInputProblem, readTask, renderTask, runKlingNext, type KlingFetch, type KlingRun } from "../src/beat-path/kling-run";

const OTHER = "klingai:kling-video@9.9";
const KEY = "test-key-0000000000000000";
const png = () => new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" });
let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
const instant = async () => {};

/** A run against a fetch that records every body it is handed (`answer` stands in for Runware). */
function harness(answer: KlingFetch) {
  const sent: { step: string; tasks: { taskType: string; [k: string]: unknown }[]; auth: string }[] = [];
  const base: Omit<KlingRun, "signal"> = {
    fetch: step => async (url, init) => { sent.push({ step, tasks: JSON.parse(init.body), auth: init.headers.Authorization }); return answer(url, init); },
    key: KEY, model: KLING_NEXT.to, image: png(), frame: "first", prompt: "Begin exactly at <<<image_1>>>: one unbroken shot, no cuts.", seconds: 14,
    poll: { initialDelayMs: 0, intervalMs: 0, maxIntervalMs: 0 }, sleep: instant, uuid,
  };
  return { sent, base };
}

describe("the model list", () => {
  it("offers Kling V4.5 Preview second, after Kling 4.0", () => {
    expect(MODELS.map(m => m.id).slice(0, 3)).toEqual(["kling-4", KLING_NEXT.id, "seedance-2.5"]);
    expect(MODELS[1].label).toBe("Kling V4.5 Preview");
  });
  it("takes 3 to 30 s on the page", () => {
    expect(clipRefusal(KLING_NEXT.id, 14)).toBeNull();
    expect(clipRefusal(KLING_NEXT.id, 31)).toMatch(/takes 3 to 30 s/);
  });
  it("is watched for well over the 4 to 8 minutes it took in our runs", () => {
    expect(KLING_NEXT.watchMinutes).toBeGreaterThanOrEqual(60);
  });
  it("is priced as a 480p draft plus a 1080p render at the listed rates", () => {
    expect(klingNextUsd(14)).toBeCloseTo(14 * (0.066 + 0.246), 6);
    expect(klingNextUsd(30)).toBeLessThan(10);
  });
});

describe("klingNextId", () => {
  it("is the published model ID unless the address names another", () => {
    for (const none of ["", "?fake=1", "?kling", "?kling="]) expect(klingNextId(none)).toBe("klingai:kling-video@4.5-preview");
    expect(klingNextId(`?kling=${OTHER}`)).toBe(OTHER);
    expect(klingNextId("?fake=1&kling=klingai%3Akling-video%409.9-pro")).toBe("klingai:kling-video@9.9-pro");
  });
  it("keeps the published ID for anything that is not a model ID", () => {
    for (const bad of ["9.9", "klingai:kling-video", "a:b@c\"}],[{", "x".repeat(200) + ":a@1", "klingai:kling video@9.9", "<script>:a@1"])
      expect(klingNextId(`?kling=${encodeURIComponent(bad)}`)).toBe(KLING_NEXT.to);
  });
});

describe("the frame's end per example (examples.ts environmentFrame)", () => {
  it("the car starts on its image; the street ends on it, except the skater, who starts on it", () => {
    expect(environmentFrame("0")).toBe("first");
    expect(environmentFrame("1")).toBe("last");
    expect(environmentFrame("1:forklift")).toBe("last");
    expect(environmentFrame("1:skater")).toBe("first");
  });
  it("Your own starts on it; another subject on the street takes the street's end", () => {
    for (const slot of ["own", "7", "", "0:anything"]) expect(environmentFrame(slot)).toBe("first");
    for (const slot of ["1:constructor", "1:__proto__", "1:dancer"]) expect(environmentFrame(slot)).toBe("last");
  });
});

describe("the two tasks", () => {
  it("the draft: 480p, one frame image, the prompt and the seconds; no references, no size", () => {
    const t = draftTask({ taskUUID: "a", model: KLING_NEXT.to, prompt: "p", seconds: 12, image: "m", frame: "last" });
    expect(t).toEqual({ taskType: "videoInference", taskUUID: "a", model: KLING_NEXT.to, positivePrompt: "p", duration: 12, resolution: "480p", inputs: { frameImages: [{ image: "m", frame: "last" }] }, deliveryMethod: "async", includeCost: true });
  });
  it("the render: only the draft ID at 1080p", () => {
    expect(renderTask({ taskUUID: "b", model: KLING_NEXT.to, draftId: "d" })).toEqual({ taskType: "videoInference", taskUUID: "b", model: KLING_NEXT.to, resolution: "1080p", inputs: { draftId: "d" }, deliveryMethod: "async", includeCost: true });
  });
  it("reads a result row's link, cost and draft ID (as Runware answered on 14 Dec 2026)", () => {
    const body = { data: [{ taskUUID: "a", taskType: "videoInference", status: "success", cost: 0.686, outputs: { draftId: "961556017316889405.4ZJz" }, videoURL: "https://vm.runware.ai/v.mp4" }] };
    expect(readTask("a", body)).toEqual({ state: "done", videoURL: "https://vm.runware.ai/v.mp4", cost: 0.686, draftId: "961556017316889405.4ZJz" });
    expect(readTask("a", { data: [{ taskUUID: "a", status: "processing" }] })).toEqual({ state: "processing" });
    expect(readTask("a", { errors: [{ taskUUID: "a", code: "unsupportedParameter", message: "no" }] })).toMatchObject({ state: "failed", message: "unsupportedParameter: no" });
    expect(readTask("a", { data: [{ taskUUID: "a", videoURL: "javascript:alert(1)" }] })).toEqual({ state: "processing" });
  });
  it("refuses bad inputs before anything is sent", () => {
    const ok = { image: png(), frame: "first", prompt: "x", seconds: 14, model: KLING_NEXT.to };
    expect(klingInputProblem(ok)).toBeNull();
    expect(klingInputProblem({ ...ok, image: new Blob(["x"], { type: "text/plain" }) })).toMatch(/PNG, JPEG or WebP/);
    expect(klingInputProblem({ ...ok, image: "data:image/png;base64,AA" })).toMatch(/could not be read/);
    expect(klingInputProblem({ ...ok, frame: "middle" })).toMatch(/first or last/);
    expect(klingInputProblem({ ...ok, prompt: " " })).toMatch(/1 to 52000/);
    expect(klingInputProblem({ ...ok, prompt: "x".repeat(52_001) })).toMatch(/1 to 52000/);
    for (const seconds of [2, 46, 12.5, NaN]) expect(klingInputProblem({ ...ok, seconds })).toMatch(/whole number/);
    expect(klingInputProblem({ ...ok, model: "kling 4.5" })).toMatch(/model ID/);
  });
});

describe("runKlingNext against the local fake provider", () => {
  it("uploads the image, sends the draft, then the render from its draft ID", async () => {
    const { sent, base } = harness(fakeFetch(() => "blob:fake-result") as KlingFetch);
    const steps: string[] = [];
    const r = await runKlingNext({ ...base, signal: new AbortController().signal, onStep: (_s, m) => steps.push(m) });
    expect(steps).toEqual(["Sending the Environment image…", "Draft at 480p…", "Rendering at 1080p…"]);
    const tasks = sent.flatMap(s => s.tasks).filter(t => t.taskType !== "getResponse");
    expect(tasks.map(t => t.taskType)).toEqual(["mediaStorage", "videoInference", "videoInference"]);
    expect(String(tasks[0].media)).toMatch(/^data:image\/png;base64,/);
    const [draft, render] = tasks.slice(1);
    expect(draft).toMatchObject({ model: KLING_NEXT.to, resolution: "480p", duration: 14, inputs: { frameImages: [{ frame: "first" }] } });
    expect(JSON.stringify(draft)).not.toMatch(/referenceImages|referenceVideos|"width"|"height"/);
    expect(render).toEqual({ taskType: "videoInference", taskUUID: r.taskUUID, model: KLING_NEXT.to, resolution: "1080p", inputs: { draftId: `fake-draft-${r.draftTaskUUID.slice(0, 8)}` }, deliveryMethod: "async", includeCost: true });
    expect(r).toMatchObject({ videoURL: "blob:fake-result", costUsd: 0, draftOnly: false });
    // The render's submit and polls go out through the render's fetch (Runs names the draft and the render apart).
    expect(sent.filter(s => s.step === "render").flatMap(s => s.tasks).every(t => t.taskUUID === r.taskUUID)).toBe(true);
    expect(sent.every(s => s.auth === `Bearer ${KEY}`)).toBe(true);
  });
  it("a draft with no draft ID is the result, and no render is sent", async () => {
    const answer: KlingFetch = async (_u, init) => {
      const t = JSON.parse(init.body)[0];
      const data = t.taskType === "mediaStorage" ? [{ taskUUID: t.taskUUID, mediaUUID: "m" }] : t.taskType === "getResponse" ? [{ taskUUID: t.taskUUID, status: "success", videoURL: "https://x/draft.mp4", cost: 0.588 }] : [{ taskUUID: t.taskUUID }];
      return { ok: true, status: 200, json: async () => ({ data }) };
    };
    const { sent, base } = harness(answer);
    const r = await runKlingNext({ ...base, signal: new AbortController().signal });
    expect(r).toMatchObject({ videoURL: "https://x/draft.mp4", draftOnly: true, costUsd: 0.588 });
    expect(sent.flatMap(s => s.tasks).filter(t => t.taskType === "videoInference")).toHaveLength(1);
  });
  it("adds the draft's and the render's costs", async () => {
    const costs: Record<string, number> = {};
    const answer: KlingFetch = async (_u, init) => {
      const t = JSON.parse(init.body)[0];
      if (t.taskType === "videoInference") costs[t.taskUUID] = t.inputs.draftId ? 2.758 : 0.686;
      const data = t.taskType === "mediaStorage" ? [{ taskUUID: t.taskUUID, mediaUUID: "m" }]
        : t.taskType === "getResponse" ? [{ taskUUID: t.taskUUID, status: "success", videoURL: "https://x/v.mp4", cost: costs[t.taskUUID], ...(costs[t.taskUUID] < 1 ? { outputs: { draftId: "d1" } } : {}) }] : [{ taskUUID: t.taskUUID }];
      return { ok: true, status: 200, json: async () => ({ data }) };
    };
    const r = await runKlingNext({ ...harness(answer).base, signal: new AbortController().signal });
    expect(r.costUsd).toBeCloseTo(3.444, 6);
    expect(r.draftCostUsd).toBe(0.686);
  });
  it("Runware's refusal comes back in its own words, with nothing left running", async () => {
    const answer: KlingFetch = async (_u, init) => {
      const t = JSON.parse(init.body)[0];
      if (t.taskType === "mediaStorage") return { ok: true, status: 200, json: async () => ({ data: [{ taskUUID: t.taskUUID, mediaUUID: "m" }] }) };
      return { ok: false, status: 400, json: async () => ({ data: [], errors: [{ code: "unsupportedParameter", message: "Parameter 'inputs.referenceImages' is not supported by this model.", taskUUID: t.taskUUID }] }) };
    };
    const err = await runKlingNext({ ...harness(answer).base, signal: new AbortController().signal }).catch(e => e);
    expect(err).toMatchObject({ code: "provider", taskUUID: undefined });
    expect(runErrorText(err)).toMatch(/^Runware reported a problem with this request: unsupportedParameter: Parameter 'inputs.referenceImages'/);
  });
  it("Stop during the draft ends the watching with the draft's task id, and no render is sent", async () => {
    const stop = new AbortController();
    const { sent, base } = harness(fakeFetch(() => "blob:x") as KlingFetch);
    const err = await runKlingNext({ ...base, signal: stop.signal, onStep: s => { if (s === "draft") setTimeout(() => stop.abort(), 1); }, sleep: () => new Promise(r => setTimeout(r, 5)) }).catch(e => e);
    const videos = sent.flatMap(s => s.tasks).filter(t => t.taskType === "videoInference");
    expect(videos).toHaveLength(1);
    expect(err).toMatchObject({ code: "aborted", taskUUID: videos[0].taskUUID });
    expect(runErrorText(err)).toMatch(/^Stopped watching\. It was already submitted/);
  });
  it("refuses a malformed key without sending anything, and never puts the key in a message", async () => {
    const { sent, base } = harness(fakeFetch(() => "blob:x") as KlingFetch);
    await expect(runKlingNext({ ...base, key: "short", signal: new AbortController().signal })).rejects.toMatchObject({ code: "invalid-key" });
    expect(sent).toHaveLength(0);
    const err = await runKlingNext({ ...base, fetch: () => async () => { throw new Error(`boom ${KEY}`); }, signal: new AbortController().signal }).catch(e => e);
    expect(err.code).toBe("provider");
    expect(err.message).not.toContain(KEY);
  });
});
