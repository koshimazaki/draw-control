/**
 * The prompt for Kling V4.5 Preview (generate.ts KLING_NEXT). The model takes no guide video and no
 * reference images: only one frame image (the Environment image, as the clip's first or last frame,
 * named `<<<image_1>>>` in the prompt) and words. So the drawn movement goes out in words: the shot's
 * subject, environment and action lines, then the camera blocks as timed lines in seconds (core
 * `timedLines`, the same text the Timed button writes), between "Begin exactly at <<<image_1>>>" or
 * "End exactly on <<<image_1>>>" and a closing line. The guide-only wording (the orange figure, the
 * white mark, the grey placeholder blocks, the other media tags) is taken out, and so are the music's
 * hits: the model hears no track. Pure: no page, no DOM.
 */
import type { TimedLine } from "@motion-studio/core";

export type FrameEnd = "first" | "last";
export const FRAME_ENDS: readonly FrameEnd[] = ["first", "last"];
/** The longest prompt sent: Kling 4.0's limit on the page (generate.ts MODELS), well inside the model's 52,000. */
export const KLING_PROMPT_MAX = 26_000;
const CLOSING = "Keep the subject's shape consistent throughout.";

/** A field without the words that only make sense beside a guide video. */
export function stripGuideWords(text: string): string {
  return text
    // Media tags: the page adds its own <<<image_1>>>; a guide video, a second image or audio are never sent.
    .replace(/<<<[a-z]+_\d+>>>/gi, " ")
    // "(the orange figure; white marks its nose)" and any other aside about the stand-in figure.
    .replace(/\s*\([^()]*\b(figure|white marks?)\b[^()]*\)/gi, "")
    // The legend: "the orange figure (with the … head) is the character".
    .replace(/[^.;,()\n]*\bfigure\b[^.;,()\n]*\bis the (character|subject)\b/gi, "")
    .replace(/[^.;,()\n]*\bwhite marks?\b[^.;,()\n]*/gi, "")
    // "grey blocks are placeholders for the environment" goes; "the grey blocks are its steel pillars" keeps the pillars.
    .replace(/[^.;,()\n]*\bgr[ae]y blocks? (are|is|mark)\s+placeholders?\b[^.;,()\n]*/gi, "")
    .replace(/\b(the )?gr[ae]y blocks? (are|is|mark) (its |the )?/gi, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\s+([,.;:])/g, "$1")
    .replace(/([,;:])(\s*[,;:])+/g, "$1")
    .replace(/^[\s,;:.]+|[\s,;:]+$/g, "")
    .trim();
}

/** A field as a sentence: one line, a capital first letter, a full stop (empty stays empty). */
function sentence(text: string): string {
  const t = stripGuideWords(text).split(/\s*\n+\s*/).filter(Boolean).join(" ").replace(/[.;,:\s]+$/, "");
  return t ? `${t[0].toUpperCase()}${t.slice(1)}.` : "";
}

/** One timed line without the music: its hit label, the lock words and "on the kick" go (the model hears no track). */
export function cameraLine(l: TimedLine): string {
  const text = l.text
    .replace(/,\s*(punching in|its move pausing) on each [a-z-]+/gi, "")
    .replace(/\s+on the (kick|snare|hi-hat|downbeat|beat)\b/gi, "")
    .trim();
  return `${l.from.toFixed(1)}–${l.to.toFixed(1)} s: ${text}${/[.!?]$/.test(text) ? "" : "."}`;
}

const isTimed = (line: string) => /^\s*(\d+(\.\d+)?–\d+(\.\d+)? s[,:]|\[\d+(\.\d+)?-\d+(\.\d+)?s\])/.test(line);

export type KlingPromptInput = {
  shot: { subject: string; environment: string; action: string };
  /** The shot's camera blocks in seconds (core `timedLines` over the page's recipe and clip). */
  timed: readonly TimedLine[];
  frame: FrameEnd;
  max?: number;
};

/**
 * The prompt: where the frame sits, one unbroken shot, the subject, the environment, the action, the
 * camera in seconds, the closing line. An action that is already timed lines (the Timed button) is the
 * timeline itself and the camera lines are not added twice. Past `max` the timeline is cut; the frame's
 * place and the closing line always stay.
 */
export function klingFramePrompt({ shot, timed, frame, max = KLING_PROMPT_MAX }: KlingPromptInput): string {
  const actionLines = shot.action.split("\n").filter(l => l.trim());
  const actionIsTimed = actionLines.length > 0 && actionLines.every(isTimed);
  const fields = [sentence(shot.subject), sentence(shot.environment), actionIsTimed ? "" : sentence(shot.action)].filter(Boolean).join(" ");
  const camera = actionIsTimed ? actionLines.map(l => sentence(l)) : timed.filter(l => l.to > l.from).map(cameraLine);
  const head = frame === "first" ? "Begin exactly at <<<image_1>>>: one unbroken shot, no cuts." : "One unbroken shot, no cuts.";
  const tail = [frame === "last" ? "End exactly on <<<image_1>>>." : "", CLOSING].filter(Boolean).join("\n");
  const body = [fields, ...(camera.length ? ["The camera, in seconds from the start:", ...camera] : [])].filter(Boolean).join("\n");
  const room = max - head.length - tail.length - 2;
  const fitted = body.length <= room ? body : body.slice(0, Math.max(0, room - 1)).replace(/\s+\S*$/, "") + "…";
  return [head, fitted, tail].filter(Boolean).join("\n");
}
