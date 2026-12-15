/**
 * The Kling V4.5 Preview prompt (kling-prompt.ts): the shot in words with the camera in seconds, the frame
 * image's place, no guide-only wording. Compared with what was sent by hand on 14 Dec 2026 (same shot order,
 * same times in seconds), not word for word.
 */
import { describe, expect, it } from "vitest";
import { timedLines } from "@motion-studio/core";
import { exampleState } from "../src/beat-path/examples";
import { beatPathRecipe } from "../src/beat-path/recipe-map";
import { TRACKS } from "../src/beat-path/tracks";
import { cameraLine, klingFramePrompt, stripGuideWords, KLING_PROMPT_MAX } from "../src/beat-path/kling-prompt";

const onTrack = (i: number) => {
  const st = exampleState(i), g = TRACKS[st.track!].grid!;
  return beatPathRecipe(st, { name: "x.mp3", licence: "MIT", bpm: g.bpm, offsetSeconds: g.offsetSeconds, lengthSeconds: 60 });
};
/** Example 2 with its hop's kick known, as on the page with the track analysed. */
const lines = (i: number) => {
  const r = onTrack(i), kick = r.reactive?.markers?.[0]?.seconds;
  return timedLines(r, { seconds: i ? 12 : 14, ...(kick !== undefined ? { bands: { hopSeconds: 0.01, low: [{ seconds: kick, strength: 1 }], mid: [], high: [], peaks: [] } } : {}) });
};
const examplePrompt = (i: number, frame: "first" | "last") => klingFramePrompt({ shot: exampleState(i).shot, timed: lines(i), frame });
const GUIDE_ONLY = /orange figure|white marks|grey blocks|placeholder|<<<video_|<<<image_2|<<<audio_|on the (kick|snare|beat|downbeat)/i;

describe("stripGuideWords", () => {
  it("takes out the stand-in figure, the white mark, the placeholder blocks and the media tags", () => {
    expect(stripGuideWords("an unbranded flying car, sleek and low (the orange figure; white marks its nose)")).toBe("an unbranded flying car, sleek and low");
    expect(stripGuideWords("the orange figure with the peach head is the character; grey blocks are placeholders for the environment")).toBe("");
    expect(stripGuideWords("a car factory floor, the grey blocks are its steel pillars and machines, car bodies on the line")).toBe("a car factory floor, steel pillars and machines, car bodies on the line");
    expect(stripGuideWords("Follow <<<video_1>>> and use <<<image_2>>> for the city")).toBe("Follow and use for the city");
  });
});

describe("cameraLine", () => {
  it("drops the music: the hit label, the lock words, 'on the kick'", () => {
    expect(cameraLine({ from: 3.1, to: 7.2, on: "beat", text: "the camera tracks alongside it, punching in on each kick; at 6.6 s it does a small hop on the kick" }))
      .toBe("3.1–7.2 s: the camera tracks alongside it; at 6.6 s it does a small hop.");
  });
});

describe("klingFramePrompt", () => {
  it("Example 1, first frame: the frame first, the fields, the camera in the drawn order and seconds, the closing line", () => {
    const p = examplePrompt(0, "first");
    expect(p.startsWith("Begin exactly at <<<image_1>>>: one unbroken shot, no cuts.\nAn unbranded flying car, sleek and low. A futuristic city at night")).toBe(true);
    expect(p).not.toMatch(GUIDE_ONLY);
    expect(p).not.toMatch(/End exactly on/);
    // The sent prompt's order: three-quarter, a push in around 3.4 s, behind from 4.5 s, the left turn (7.3 s), overhead, pushing in to land.
    const order = ["0.0–3.3 s: the camera follows from a three-quarter angle", "3.3–3.9 s: the camera moves in closer", "4.5–8.9 s: the camera follows from behind", "at 7.3 s it turns left", "8.9–10.0 s: top view", "10.0–14.0 s: top view, looking straight down on it, pushing in"];
    const at = order.map(s => p.indexOf(s));
    expect(at.every(i => i > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(p.endsWith("Keep the subject's shape consistent throughout.")).toBe(true);
    expect(p.length).toBeLessThanOrEqual(KLING_PROMPT_MAX);
  });
  it("Example 2, last frame: close on the feet, alongside and back by 3.1 s, the hop at 6.6 s, rising from 7.2 s, then the frame", () => {
    const p = examplePrompt(1, "last");
    expect(p.startsWith("One unbroken shot, no cuts.\nA young woman running")).toBe(true);
    expect(p).not.toMatch(GUIDE_ONLY);
    expect(p).not.toMatch(/Begin exactly/);
    const order = ["0.0–3.1 s: the camera tracks alongside it", "low and close on its feet", "3.1–7.2 s: the camera tracks alongside it, then pulls back to about 13 m", "at 6.6 s it does a small hop", "7.2–12.0 s: the camera follows from a three-quarter angle, then rises", "End exactly on <<<image_1>>>.", "Keep the subject's shape consistent throughout."];
    const at = order.map(s => p.indexOf(s));
    expect(at.every(i => i > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });
  it("an action that is already timed lines is the timeline, not added twice", () => {
    const shot = { subject: "a fox", environment: "a forest", action: "0.0–2.0 s: it runs\n2.0–4.0 s, on the snare: it jumps" };
    const p = klingFramePrompt({ shot, timed: [{ from: 0, to: 4, text: "the camera holds still" }], frame: "first" });
    expect(p).toBe("Begin exactly at <<<image_1>>>: one unbroken shot, no cuts.\nA fox. A forest.\nThe camera, in seconds from the start:\n0.0–2.0 s: it runs.\n2.0–4.0 s, on the snare: it jumps.\nKeep the subject's shape consistent throughout.");
  });
  it("stays within the limit, keeping the frame's place and the closing line", () => {
    const long = { subject: "a fox", environment: "a forest", action: "it runs ".repeat(4000) };
    const p = klingFramePrompt({ shot: long, timed: [], frame: "last", max: 2000 });
    expect(p.length).toBeLessThanOrEqual(2000);
    expect(p.startsWith("One unbroken shot, no cuts.")).toBe(true);
    expect(p.endsWith("End exactly on <<<image_1>>>.\nKeep the subject's shape consistent throughout.")).toBe(true);
    expect(klingFramePrompt({ shot: long, timed: [], frame: "first" }).length).toBeLessThanOrEqual(KLING_PROMPT_MAX);
  });
  it("an empty shot still says where the frame sits", () => {
    expect(klingFramePrompt({ shot: { subject: "", environment: "", action: "" }, timed: [], frame: "first" }))
      .toBe("Begin exactly at <<<image_1>>>: one unbroken shot, no cuts.\nKeep the subject's shape consistent throughout.");
  });
});
