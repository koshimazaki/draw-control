/**
 * Kling V4.5 Preview with the local fake provider (`?fake=1`, no key): its published clip beside the preview and in
 * the Gallery on both examples; a run on Example 1 sends a 480p draft with the Environment image as the first frame
 * and then a 1080p render from the draft ID, Example 2 the same with the image as the last frame; without an
 * Environment image nothing is sent; Kling 4.0 still sends its own form (720p, two reference images, the guide
 * video). `KLING_SMOKE_OUT=<file>` writes the captured request bodies there (data URIs shortened).
 * Runs on its own (`node scripts/smoke-beat-path-kling.mjs`, its own dev server) and from smoke-beat-path.mjs.
 */
import { writeFileSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";

const short = v => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "string" && x.startsWith("data:") ? `${x.slice(0, 32)}… (${x.length} chars)` : x)));

export async function smokeBeatPathKling(browser, base, { fail }) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [], captured = {};
  page.on("pageerror", e => errors.push(e.message));
  try {
    await page.goto(`${base}/path.html?fake=1`);
    await page.waitForFunction(() => window.__beatPath?.recipe().audio && document.querySelector("#keySlot arena-key"), null, { timeout: 60_000 });
    const ex = async v => { await page.click(`[data-control="example"] [data-value="${v}"]`); await page.waitForFunction(v => document.querySelector(`[data-control="example"] [data-value="${v}"]`)?.getAttribute("aria-checked") === "true", v); };
    const pick = id => page.click(`[data-control="model"] [data-value="${id}"]`);
    const envLoaded = () => page.waitForFunction(() => /url\(/.test(document.getElementById("thumbEnvironment")?.style.backgroundImage ?? ""), null, { timeout: 30_000 });
    const tasks = () => page.evaluate(() => (globalThis.__fakeTasks ?? []).filter(t => t.taskType !== "getResponse"));
    const reset = () => page.evaluate(() => { globalThis.__fakeTasks = []; document.getElementById("status").textContent = ""; });
    const run = async () => {
      await page.click("#runGenerate");
      await page.waitForSelector("#costDialog:not([hidden])", { timeout: 60_000 });
      const question = await page.textContent("#costText");
      await page.click("#costOk");
      await page.waitForFunction(() => document.getElementById("runGenerate").textContent.trim() === "Generate", null, { timeout: 120_000 });
      return question;
    };

    for (const [slot, clip, frame, seconds] of [["0", "kling45-flyer.mp4", "first", 14], ["1", "kling45-runner.mp4", "last", 12]]) {
      await ex(slot); await envLoaded();
      // The published clip beside the preview, as for the other models.
      await pick("kling-4.5-preview");
      await page.waitForFunction(clip => document.querySelector("#generateSlot arena-player")?.video?.src.endsWith(clip), clip, { timeout: 30_000 })
        .catch(() => fail(`Example ${Number(slot) + 1}: choosing Kling V4.5 Preview did not show ${clip} beside the preview`));
      await reset();
      const question = await run();
      const sent = await tasks(), videos = sent.filter(t => t.taskType === "videoInference"), [draft, render] = videos;
      captured[`example${Number(slot) + 1}`] = { question, tasks: short(sent), status: await page.textContent("#status") };
      const say = `Example ${Number(slot) + 1}`;
      if (!/480p draft/.test(question) || !/no guide video or reference images/.test(question) || !/4 to 8 minutes/.test(question) || !/Stop only stops the watching/.test(question)) fail(`${say}: the cost question does not describe the draft and render: ${question}`);
      if (!question.includes(`About ${(seconds * 0.312).toFixed(2)} USD`)) fail(`${say}: the estimate is not ${seconds} s × 0.312 USD: ${question}`);
      if (videos.length !== 2) { fail(`${say}: ${videos.length} video tasks sent, not 2`); continue; }
      if (draft.model !== "klingai:kling-video@4.5-preview" || draft.resolution !== "480p" || draft.duration !== seconds) fail(`${say}: the draft is ${draft.model} ${draft.resolution} ${draft.duration} s`);
      if (draft.inputs?.frameImages?.length !== 1 || draft.inputs.frameImages[0].frame !== frame) fail(`${say}: the draft's frame images are ${JSON.stringify(draft.inputs?.frameImages)}`);
      if (draft.inputs.referenceImages || draft.inputs.referenceVideos || "width" in draft || "height" in draft) fail(`${say}: the draft carries references or a size`);
      if (!/<<<image_1>>>/.test(draft.positivePrompt) || /orange figure|<<<video_1>>>|<<<image_2>>>/.test(draft.positivePrompt)) fail(`${say}: the draft's prompt: ${draft.positivePrompt}`);
      if (JSON.stringify(Object.keys(render.inputs)) !== '["draftId"]' || render.resolution !== "1080p" || "positivePrompt" in render || "duration" in render) fail(`${say}: the render is ${JSON.stringify(render)}`);
      if (render.inputs.draftId !== `fake-draft-${draft.taskUUID.slice(0, 8)}`) fail(`${say}: the render's draft ID is not the draft's`);
      const shown = await page.evaluate(() => ({ player: document.querySelector('#generateSlot arena-player[label="Output"]')?.video?.src ?? null, pane: !document.getElementById("screenOutput").hidden }));
      if (!shown.player?.startsWith("blob:") || !shown.pane) fail(`${say}: the result is not in the pane (${JSON.stringify(shown)})`);
    }

    // Kling 4.0, unchanged: the guide video, both reference images, 720p.
    await ex("1"); await pick("kling-4"); await reset();
    await run();
    const k4 = (await tasks()).filter(t => t.taskType === "videoInference");
    captured.kling4 = short(k4);
    const t4 = k4[0];
    if (k4.length !== 1 || t4.model !== "klingai:kling-video@4.0" || t4.resolution !== "720p" || t4.inputs?.referenceImages?.length !== 2 || t4.inputs?.referenceVideos?.length !== 1)
      fail(`Kling 4.0 no longer sends its own form: ${JSON.stringify(short(k4))}`);

    // No Environment image: refused before anything is sent.
    await ex("own"); await pick("kling-4.5-preview");
    await page.fill("#shotSubject", "a paper plane"); await page.press("#shotSubject", "Tab");
    await reset(); await page.click("#runGenerate");
    const refusal = await page.textContent("#status");
    captured.noEnvironment = refusal;
    if (!/starts from the Environment image, because it takes no guide video/.test(refusal ?? "") || (await tasks()).length) fail(`Without an Environment image: "${refusal}", ${(await tasks()).length} tasks`);

    // The Gallery: a Kling V4.5 Preview tile with a clip that plays, on both examples' rows.
    const rows = page.locator("#gallerySlot article");
    for (const [i, clip] of [[0, "kling45-flyer.mp4"], [1, "kling45-runner.mp4"]]) {
      const tile = rows.nth(i).locator("figure.row-tile").filter({ has: page.locator("figcaption", { hasText: "Kling V4.5 Preview" }) });
      await tile.scrollIntoViewIfNeeded();
      const ok = await tile.locator("video").evaluate(async (v, clip) => {
        if (!v.src.endsWith(clip)) return `src ${v.src}`;
        // The row's own playhead drives its videos (it stays paused here): the clip is playable once it has decoded frames.
        for (let k = 0; k < 100 && v.readyState < 2; k++) await new Promise(r => window.setTimeout(r, 100));
        return v.readyState >= 2 && v.duration > 10 && v.videoWidth > 0 ? `plays (${v.videoWidth}×${v.videoHeight}, ${v.duration.toFixed(1)} s)` : `readyState ${v.readyState}`;
      }, clip).catch(e => e.message);
      captured[`gallery${i + 1}`] = ok;
      if (!ok.startsWith("plays")) fail(`Gallery row ${i + 1}: the Kling V4.5 Preview tile: ${ok}`);
    }
    if (errors.length) fail(`page errors: ${errors.join(" | ")}`);
    if (process.env.KLING_SMOKE_OUT) writeFileSync(process.env.KLING_SMOKE_OUT, JSON.stringify(captured, null, 1) + "\n");
    console.log(`draw control kling 4.5 preview: Example 1 first frame 14 s and Example 2 last frame 12 s sent as draft then render; Kling 4.0 unchanged; no Environment image refused; Gallery tiles ${captured.gallery1}, ${captured.gallery2}`);
  } finally { await page.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const { createServer } = await import("vite");
  const { chromium } = await import("playwright-core");
  const fail = msg => { console.error(`SMOKE FAIL: ${msg}`); process.exitCode = 1; };
  const server = await createServer({ root: new URL("../packages/studio/", import.meta.url).pathname, server: { port: 5183, host: "127.0.0.1" }, logLevel: "warn" });
  await server.listen();
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome", headless: true });
  try { await smokeBeatPathKling(browser, server.resolvedUrls.local[0].replace(/\/$/, ""), { fail }); }
  finally { await browser.close(); await server.close(); }
  console.log(process.exitCode ? "KLING SMOKE: FAILED" : "KLING SMOKE: OK");
}
