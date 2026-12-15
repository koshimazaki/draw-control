import assert from "node:assert/strict";

/** Switch between rows sharing a guide, checking the editor's shot, refs, playing video and per-model choices. */
export async function smokeLibrary(browser, base) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  try {
    await page.goto(base + "/path.html#gallery");
    const rows = page.locator("#gallerySlot article");
    await rows.nth(3).waitFor();
    const cases = [
      [rows.nth(2), "skateboarder"],
      [rows.nth(3), "forklift"],
      [rows.nth(1), "woman running"],
      [rows.first(), "flying car"],
      [rows.nth(2), "skateboarder"],
    ];
    const waitForSubject = subject => page.waitForFunction(expected =>
      document.getElementById("shotSubject").value.includes(expected)
      && document.getElementById("play").getAttribute("aria-label") === "Pause", subject);
    for (const [row, subject] of cases) {
      await row.getByRole("button", { name: "Load into the editor" }).click();
      await waitForSubject(subject);
      for (const kind of ["Character", "Environment"]) {
        const src = await row.locator("figure").filter({ has: page.locator("figcaption", { hasText: new RegExp("^" + kind + "$") }) }).locator("img").getAttribute("src");
        await page.waitForFunction(async ({ src, kind }) => {
          const thumb = document.getElementById("thumb" + kind);
          const url = thumb.style.backgroundImage.match(/url\("(.*)"\)/)?.[1];
          if (!url) return false;
          const hash = async u => Array.from(new Uint8Array(await window.crypto.subtle.digest("SHA-256", await (await window.fetch(u)).arrayBuffer()))).join();
          return await hash(url) === await hash(src);
        }, { src, kind });
      }
      for (const [index, id] of ["kling-4", "kling-4.5-preview", "seedance-2.5", "h3", "flux-3.1-video", "happywan"].entries()) {
        const button = page.locator(`[data-control=model] [data-value="${id}"]`);
        if (await button.getAttribute("aria-checked") !== "true") await button.click();
        const url = await row.locator('figure[data-clip-kind="published"]').nth(index).locator("a").getAttribute("href");
        await page.waitForFunction(url => {
          const video = document.querySelector("#generateSlot arena-player")?.video;
          return video?.src === url && !video.paused && video.currentTime > 0;
        }, url);
      }
    }
    const skater = rows.nth(2), choices = skater.getByRole("combobox", { name: "Kling 4.0 saved takes" });
    const alternate = await choices.locator("option").last().getAttribute("value");
    await choices.selectOption(alternate);
    await skater.getByRole("button", { name: "Load into the editor" }).click();
    await page.waitForFunction(url => document.querySelector("#generateSlot arena-player")?.video?.src === url, alternate);
    await page.locator("#shotSubject").fill("Skateboarder edit");
    await page.locator("#shotSubject").press("Tab");
    await page.locator("#clearCharacter").click();
    await rows.nth(1).getByRole("button", { name: "Load into the editor" }).click();
    await waitForSubject("woman running");
    assert.match(await page.locator("#shotSubject").inputValue(), /woman running/);
    assert.ok(await page.locator("#clearCharacter").isVisible());
    await skater.getByRole("button", { name: "Load into the editor" }).click();
    await waitForSubject("Skateboarder edit");
    assert.equal(await page.locator("#shotSubject").inputValue(), "Skateboarder edit");
    assert.ok(await page.locator("#clearCharacter").isHidden());
    await page.locator('[data-control="example"] [data-value="0"]').click();
    await page.locator('[data-control="example"] [data-value="1"]').click();
    await page.waitForFunction(() => document.getElementById("shotSubject").value === "Skateboarder edit");
    console.log("Gallery → editor: all four subjects, six models, both reference images, playback, preferred and alternate takes verified.");
  } finally { await page.close(); }
}
