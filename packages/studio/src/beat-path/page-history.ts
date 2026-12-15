/**
 * Runs: the header button beside the key and its list of this browser's generations (the run
 * log, run-log.ts), newest first: when, which model, which example, the state, the cost, and
 * the task id. A done video shows in the output again (Show) or opens in a tab; an image opens.
 * A run still processing after a reload is asked for again every 15 s while the key is
 * connected (up to an hour after it was sent), and Check asks at once. Each finished run's file
 * is copied into the browser as soon as it is done (run-assets.ts), so Show and Download still
 * work after the provider's link has gone (Runware keeps no results for re-download). Split from
 * page-generate.ts.
 */
import { checkRun, type RunEntry, type RunLog } from "./run-log";
import { slotLabel } from "./library-slot";
import { pageSlot } from "./examples";
import { download, pruneAssets, saveAsset, savedBlob, shouldCopy, storedLookup } from "./run-assets";
import { results } from "./result-fetch";

type Deps = {
  $: <T extends HTMLElement = HTMLElement>(id: string) => T;
  log: RunLog;
  /** The key, when connected. */
  key(): string | null;
  /** Show a video result in the output pane of its example (`url`: the browser's copy when there is one). */
  show(entry: RunEntry, url: string): void;
  say(text: string): void;
  /** A run this page is polling itself right now (the embed's own poll fills it in): not asked for twice. */
  live(entry: RunEntry): boolean;
  /** Whether a link is still held by the page (an output pane of some example, or the gallery): its copy is not released. */
  inUse(url: string): boolean;
};

// Asked for again for three hours after it was sent: a long model (Kling V4.5 Preview) plus its queue can pass one.
const RESUME_MS = 15_000, RESUME_FOR_MS = 3 * 60 * 60_000;
/** A slot that left the page (a run made on Example 3 or 4) reads as Your own, where Show opens it. */
const exampleName = (slot: string) => slotLabel(pageSlot(slot));
const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const stateWord = (e: RunEntry) => e.status === "done" ? "done" : e.status === "failed" ? "failed" : e.local ? "local" : "processing";

export function bindHistory(d: Deps) {
  const button = d.$("runsButton"), pop = d.$("runsPop"), list = d.$("runsList"), count = d.$("runsCount");
  /** The links made for Show from the browser's copy, per run; released once nothing holds them (`release`). */
  const shown = new Map<string, string>();
  /**
   * Release every Show link no output pane or gallery holds any more (replaced, or its run left the log),
   * except the run `keep`'s; a later Show makes it again from the browser's copy.
   */
  function release(keep?: string) {
    for (const [id, url] of shown) if (id !== keep && !d.inUse(url)) { URL.revokeObjectURL(url); shown.delete(id); }
  }
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };

  async function check(e: RunEntry, quiet = false) {
    const key = d.key();
    if (!key) { if (!quiet) d.say("Connect your Runware key to ask about this run"); return; }
    try {
      const was = e.status, now = await checkRun(d.log, e.taskUUID, key);
      if (!quiet) d.say(now?.status === "processing" ? `${e.model}: still processing` : now?.status === "done" ? `${e.model}: ready` : `${e.model}: ${now?.error ?? "failed"}`);
      else if (was === "processing" && now?.status === "done") d.say(`${e.model} (${exampleName(e.slot)}): the run from before is ready · open Runs`);
    } catch (err) { if (!quiet) d.say(`Could not reach Runware: ${(err as Error).message}`); }
  }

  function render() {
    const runs = d.log.list(), pending = runs.filter(r => r.status === "processing" && !r.local).length;
    count.textContent = pending ? String(pending) : runs.length ? String(runs.length) : "";
    count.classList.toggle("busy", pending > 0);
    if (pop.hidden) return;
    if (!runs.length) { list.replaceChildren(el("p", "muted runs-empty", "No runs yet. Each generation is listed here, kept in this browser, so a reload never loses one.")); return; }
    list.replaceChildren(...runs.map(r => {
      const row = el("div", `run-row ${r.status}`);
      const head = el("div", "run-head");
      head.append(el("span", "run-time mono", time(r.at)), el("span", "run-model", `${r.model} · ${r.kind}`), el("span", "run-where muted", exampleName(r.slot)), el("span", `run-state ${stateWord(r)}`, stateWord(r)));
      const foot = el("div", "run-foot");
      const id = el("button", "link-act run-id mono", r.taskUUID.slice(0, 8));
      id.type = "button"; id.title = `Task ${r.taskUUID} · click to copy`;
      id.onclick = () => void navigator.clipboard?.writeText(r.taskUUID).then(() => d.say("Task id copied"), () => d.say(r.taskUUID));
      foot.append(id);
      if (typeof r.cost === "number") foot.append(el("span", "muted mono", `${r.cost.toFixed(2)} USD`));
      if (r.error) foot.append(el("span", "run-error", r.error));
      // A local preview's result is an in-page link: the page releases it (a newer run, a reload), so Runs never
      // offers it and reaches that run only through the browser's copy.
      const linkAlive = !!r.url && !r.url.startsWith("blob:"), reachable = r.saved || linkAlive;
      if (r.status === "done" && reachable) {
        if (r.kind === "video") {
          const show = el("button", "link-act", "Show"); show.type = "button";
          // One link per run for the browser's copy, made on the first Show and reused after (not one per click).
          show.onclick = async () => {
            let url = shown.get(r.taskUUID);
            if (!url) { const b = await savedBlob(r); if (b) { url = URL.createObjectURL(b); shown.set(r.taskUUID, url); } }
            url ??= linkAlive ? r.url! : undefined;
            if (!url) { d.say(`${r.model}: this browser no longer has the copy, and the run's link was only for that page`); return; }
            d.show(r, url); pop.hidden = true;
            release(r.taskUUID);
          };
          foot.append(show);
        }
        const get = el("button", "link-act", "Download"); get.type = "button";
        get.onclick = async () => { const how = await download(r); d.say(how === "opened" ? "The link opened in a new tab: save it from there (it does not let the page copy it)" : `Downloaded${how === "saved" ? " from this browser's copy" : ""}`); };
        foot.append(get);
        if (linkAlive && !r.url!.startsWith("blob:")) { const open = el("a", "link-act", "Open ↗") as HTMLAnchorElement; open.href = r.url!; open.target = "_blank"; open.rel = "noopener"; foot.append(open); }
      }
      if (r.status === "done") foot.append(el("span", `run-kept ${r.saved ? "on" : ""}`, r.saved ? "kept in this browser" : r.saved === false ? `link only: ${r.saveError ?? "not copied"}` : "copying…"));
      if (r.status === "processing" && !r.local) { const c = el("button", "link-act", "Check"); c.type = "button"; c.onclick = () => void check(r); foot.append(c); }
      row.append(head, foot);
      return row;
    }));
  }

  button.onclick = () => { pop.hidden = !pop.hidden; render(); };
  window.addEventListener("pointerdown", e => { if (!pop.hidden && !pop.contains(e.target as Node) && !button.contains(e.target as Node)) pop.hidden = true; });
  window.addEventListener("keydown", e => { if (e.key === "Escape") pop.hidden = true; });
  // A run that has just finished: its file is copied into the browser (tried a few times, run-assets.ts).
  // A copy that failed is tried again once per page load while the provider's link may still work.
  const tried = new Set<string>();
  const keep = () => {
    for (const r of d.log.list()) if (shouldCopy(r, Date.now(), performance.timeOrigin, tried.has(r.taskUUID))) {
      tried.add(r.taskUUID);
      void saveAsset(d.log, r);
    }
  };
  // A result kept here is played and downloaded from here, not fetched again (result-fetch.ts).
  results.setStored(storedLookup(d.log));
  d.log.onChange(() => { render(); keep(); release(); });
  render(); keep(); void pruneAssets(d.log);

  // Runs left processing (a reload, a closed tab): asked for again while the key is connected.
  setInterval(() => {
    for (const r of d.log.pending()) if (!d.live(r) && Date.now() - r.at < RESUME_FOR_MS) void check(r, true);
  }, RESUME_MS);
  return { render };
}
