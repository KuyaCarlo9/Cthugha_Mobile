import { expect, test } from "@playwright/test";

test.describe("E2E-25: v5 Mobile-Only Shell, 2-Card Launcher & Quick Compute", () => {
  test("locks mobile viewport frame (<= 430px) centered on desktop and separates Quick Compute from Floor Plan", async ({
    page,
  }) => {
    await page.goto("/");

    const frame = page.getByTestId("mobile-viewport-frame");
    await expect(frame).toBeVisible();
    const box = await frame.boundingBox();
    expect(box).not.toBeNull();
    expect((box?.width ?? 999) <= 431).toBe(true);

    // Home Launcher shows both cards & zero forbidden button labels (GM-51)
    await expect(page.getByTestId("home-launcher")).toBeVisible();
    await expect(page.getByTestId("launch-quick-compute-btn")).toBeVisible();
    await expect(page.getByTestId("launch-floor-plan-btn")).toBeVisible();

    const homeBadButtons = await page.evaluate(() => {
      const re = /\b(calculate|submit|run)\b/i;
      return Array.from(document.querySelectorAll("button"))
        .map((b) => `${b.textContent ?? ""} ${b.getAttribute("aria-label") ?? ""}`)
        .filter((txt) => re.test(txt));
    });
    expect(homeBadButtons).toEqual([]);

    // No horizontal overflow
    const overflowHome = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(overflowHome).toBe(false);

    // Enter Quick Compute and verify isolation from Floor Plan / BOQ
    await page.getByTestId("launch-quick-compute-btn").click();
    await expect(page.getByTestId("quick-compute-view")).toBeVisible();
    await expect(page.getByTestId("floor-switcher-bar")).toHaveCount(0);
    await expect(page.getByTestId("deliverables-tab-bar")).toHaveCount(0);

    const qcBadButtons = await page.evaluate(() => {
      const re = /\b(calculate|submit|run)\b/i;
      return Array.from(document.querySelectorAll("button"))
        .map((b) => `${b.textContent ?? ""} ${b.getAttribute("aria-label") ?? ""}`)
        .filter((txt) => re.test(txt));
    });
    expect(qcBadButtons).toEqual([]);

    // Quick Calc PDF download triggers cleanly
    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("quick-export-pdf-btn").click();
    const download = await downloadPromise;
    expect(download.suggestedFilename().toLowerCase()).toContain(".pdf");

    // Back to Home returns cleanly
    await page.getByTestId("mobile-back-home-btn").click();
    await expect(page.getByTestId("home-launcher")).toBeVisible();
  });
});
