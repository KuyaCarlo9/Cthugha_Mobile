import fs from "node:fs";
import { expect, test } from "@playwright/test";

test.describe("E2E-08: LocalStorage Persistence & .afss.json Portability Round-Trip", () => {
  test("restores modified project state across page reload and round-trips .afss.json with byte-identical inputHash", async ({
    page,
  }) => {
    await page.goto("/");
    await page.evaluate(() => {
      window.localStorage.clear();
      const w = window as unknown as {
        __AFSS_STORE__: { getState: () => { resetAllToDefaults: () => void } };
      };
      w.__AFSS_STORE__.getState().resetAllToDefaults();
    });

    // Modify inputs: Title, Hazard Class -> OH2, Sloped Ceiling -> true, Elevation -> 14.5 m
    await page.getByTestId("input-project-title").fill("Makati Tower Feasibility");
    await page.getByTestId("select-hazard-class").selectOption("OH2");
    await page.getByTestId("checkbox-sloped-ceiling").check();
    await page.getByTestId("input-elevation").fill("14.5");
    await page.getByTestId("input-elevation").blur();

    const savedHash = await page.evaluate(() => {
      const w = window as unknown as {
        __AFSS_STORE__: { getState: () => { lastResult: { inputHash: string } } };
      };
      return w.__AFSS_STORE__.getState().lastResult.inputHash;
    });

    // Reload page and verify localStorage restoration
    await page.reload();

    await expect(page.getByTestId("input-project-title")).toHaveValue("Makati Tower Feasibility");
    await expect(page.getByTestId("select-hazard-class")).toHaveValue("OH2");
    await expect(page.getByTestId("checkbox-sloped-ceiling")).toBeChecked();

    const restoredHash = await page.evaluate(() => {
      const w = window as unknown as {
        __AFSS_STORE__: { getState: () => { lastResult: { inputHash: string } } };
      };
      return w.__AFSS_STORE__.getState().lastResult.inputHash;
    });
    expect(restoredHash).toBe(savedHash);

    // Export .afss.json file
    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("btn-export-json").click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toContain(".afss.json");

    const downloadedPath = await download.path();
    expect(downloadedPath).toBeTruthy();
    const exportedBuffer = fs.readFileSync(downloadedPath!);

    // Reset store to defaults
    await page.evaluate(() => {
      const w = window as unknown as {
        __AFSS_STORE__: { getState: () => { resetAllToDefaults: () => void } };
      };
      w.__AFSS_STORE__.getState().resetAllToDefaults();
    });

    const defaultHash = await page.evaluate(() => {
      const w = window as unknown as {
        __AFSS_STORE__: { getState: () => { lastResult: { inputHash: string } } };
      };
      return w.__AFSS_STORE__.getState().lastResult.inputHash;
    });
    expect(defaultHash).not.toBe(savedHash);

    // Import the .afss.json file and verify byte-identical inputHash restoration
    await page.getByTestId("input-import-json").setInputFiles({
      name: "makati-tower.afss.json",
      mimeType: "application/json",
      buffer: exportedBuffer,
    });

    await expect(page.getByTestId("input-project-title")).toHaveValue("Makati Tower Feasibility");
    const importedHash = await page.evaluate(() => {
      const w = window as unknown as {
        __AFSS_STORE__: { getState: () => { lastResult: { inputHash: string } } };
      };
      return w.__AFSS_STORE__.getState().lastResult.inputHash;
    });
    expect(importedHash).toBe(savedHash);
  });
});
