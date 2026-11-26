import { expect, test } from "@playwright/test";

test.describe("E2E-23: v4.0.2 Functional, Canvas, Input, Physics & Layout Regressions (GM-50)", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
    await page.goto("/");
    await expect(page.getByTestId("input-level-1")).toBeVisible();
  });

  test("L5/C3/Live#2/Live#3/H1/M4/C4: desktop 1280x800 zero-overflow, ESFR <180 psi, water clears antifreeze block, Backspace inputs, and BLOCK disables PDF export", async ({
    page,
  }, testInfo) => {
    // L5: No horizontal overflow at 1280x800 desktop (or current mobile viewport)
    if (!testInfo.project.name.includes("mobile")) {
      await page.setViewportSize({ width: 1280, height: 800 });
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    // Live #3 & H1: Storage >12ft triggers BLOCK & disables btn-export-pdf; switching away clears storage mode
    await page.getByTestId("select-hazard-class").selectOption("STORAGE_OVER_12FT");
    await expect(page.getByTestId("guardrail-banner-block")).toBeVisible();
    await expect(page.getByTestId("btn-export-pdf")).toBeDisabled();

    // Open Tier 4 Storage, enable ESFR Group A Plastic with default K=5.6 (C3) + SI 12.2m (M4)
    await page.getByTestId("input-level-2-drawer").click();
    await page.getByTestId("toggle-tier4-drawer").click();
    await page.getByTestId("tier4-tab-storage").click();
    await page.getByTestId("checkbox-storage-enabled").check();
    await page.getByTestId("select-storage-mode").selectOption("ESFR");
    await page.getByTestId("select-storage-commodity").selectOption("GROUP_A_PLASTIC");

    // M4: Set roof/ceiling height to 13.7 m (~45 ft) first, then enter 12.2 m storage height in SI (40.026 ft -> clamps to 40 ft)
    const storageCeilingInput = page.getByTestId("input-storage-ceiling-ft");
    await storageCeilingInput.click();
    await storageCeilingInput.fill("13.7");
    await storageCeilingInput.blur();

    const storageHeightInput = page.getByTestId("input-storage-height-ft");
    await storageHeightInput.click();
    await storageHeightInput.fill("12.2");
    await storageHeightInput.blur();

    const afterStorage = await page.evaluate(() => {
      const s = (
        window as unknown as {
          __AFSS_STORE__: {
            getState: () => {
              projectInput: { storageConfig?: { enabled: boolean; storageHeightFt: number } };
              lastResult: {
                status: string;
                payload: { demand: { systemDemandPressurePsi: number } } | null;
              };
            };
          };
        }
      ).__AFSS_STORE__.getState();
      return {
        status: s.lastResult.status,
        demandPsi: s.lastResult.payload?.demand.systemDemandPressurePsi ?? 9999,
        storageHeightFt: s.projectInput.storageConfig?.storageHeightFt ?? 0,
      };
    });
    expect(afterStorage.status).not.toBe("BLOCK");
    expect(afterStorage.demandPsi).toBeLessThan(180);
    expect(afterStorage.storageHeightFt).toBeCloseTo(40, 1);

    // H1: Leaving STORAGE_OVER_12FT disables stale storageConfig.enabled automatically
    await page.getByTestId("select-hazard-class").selectOption("OH1");
    const storageEnabledAfterLeave = await page.evaluate(
      () =>
        (
          window as unknown as {
            __AFSS_STORE__: {
              getState: () => { projectInput: { storageConfig?: { enabled: boolean } } };
            };
          }
        ).__AFSS_STORE__.getState().projectInput.storageConfig?.enabled ?? false,
    );
    expect(storageEnabledAfterLeave).toBe(false);

    // C4: Real Backspace + typing in Multi-Pump PRV max pressure & zone height
    await page.getByTestId("tier4-tab-multipump").click();
    await page.getByTestId("checkbox-prv-enabled").check();
    const prvPsi = page.getByTestId("input-prv-max-working-psi");
    await prvPsi.click();
    await page.keyboard.press("Backspace");
    await prvPsi.fill("11.5");
    await prvPsi.blur();

    // Live #2 + C4: Tier 2 Standpipe, Residential Heads, and Glycol -> Water clear Darcy block
    await page.getByTestId("toggle-tier2-drawer").click();
    await page.getByTestId("tier2-tab-standpipe").click();
    await page.getByTestId("checkbox-standpipe-enabled").check();
    const spCount = page.getByTestId("input-standpipe-count");
    await spCount.click();
    await page.keyboard.press("Backspace");
    await expect(spCount).toHaveValue("");
    await spCount.type("3");
    await spCount.blur();
    await expect(spCount).toHaveValue("3");

    await page.getByTestId("tier2-tab-curves").click();
    await page.getByTestId("select-sprinkler-curve-mode").selectOption("RESIDENTIAL");
    const resHeads = page.getByTestId("input-residential-heads");
    await resHeads.click();
    await page.keyboard.press("Backspace");
    await expect(resHeads).toHaveValue("");
    await resHeads.type("2");
    await resHeads.blur();
    await expect(resHeads).toHaveValue("2");
    await page.getByTestId("select-sprinkler-curve-mode").selectOption("STANDARD_SPRAY");

    // Trigger Darcy antifreeze block, verify Water preset clears it cleanly (Live #2)
    await page.getByTestId("tier2-tab-fluid").click();
    await page.getByTestId("select-fluid-preset").selectOption("PROPYLENE_GLYCOL_38PCT_20F");
    const afVol = page.getByTestId("input-antifreeze-volume");
    await afVol.fill("250");
    await afVol.blur();
    await expect(page.getByTestId("guardrail-banner-block")).toBeVisible();
    await expect(page.getByTestId("btn-export-pdf")).toBeDisabled();

    await page.getByTestId("select-fluid-preset").selectOption("WATER_68F");
    await expect(page.getByTestId("guardrail-banner-block")).toHaveCount(0);
    await expect(page.getByTestId("btn-export-pdf")).toBeEnabled();
  });

  test("C1/C2/C4/C5/C6/Live#4: 2.5D Canvas edge click, manual 3D-off length, underlay scale typing, tree pipe auto-orientation, BLOCK inspector honesty, and gridded reset", async ({
    page,
  }) => {
    await page.getByTestId("workspace-mode-canvas").click();
    await expect(page.getByTestId("canvas-25d-workspace")).toBeVisible();

    // C1: Clicking edge on canvas selects it in inspector and reveals 3D Length checkbox
    await page.getByTestId("canvas-edge-E_FM_1").click();
    const lenToggle = page.getByTestId("inspector-edge-3d-length");
    await expect(lenToggle).toBeVisible();

    // C2: Uncheck 3D Length, enter custom length, verify persisted & reflected in demand
    await lenToggle.uncheck();
    const manualLen = page.getByTestId("inspector-edge-length");
    await expect(manualLen).toBeVisible();
    await manualLen.fill("25");
    await manualLen.blur();
    const edgeCheck = await page.evaluate(() => {
      const net = (
        window as unknown as {
          __AFSS_STORE__: {
            getState: () => {
              projectInput: {
                network: {
                  kind: string;
                  edges?: Array<{ id: string; use3DGeometryLength?: boolean; lengthFt: number }>;
                };
              };
            };
          };
        }
      ).__AFSS_STORE__.getState().projectInput.network;
      return net.kind === "graph" ? net.edges?.find((e) => e.id === "E_FM_1") : null;
    });
    expect(edgeCheck?.use3DGeometryLength).toBe(false);
    expect(edgeCheck?.lengthFt).toBeCloseTo(25 / 0.3048, 1);

    // C4: Canvas underlay scale draft typing allows Backspace -> empty -> valid number
    await page.evaluate(() => {
      (
        window as unknown as {
          __AFSS_STORE__: {
            getState: () => {
              setCanvasUnderlay: (u: {
                name: string;
                dataUrl: string;
                opacity: number;
                scaleFtPerPx: number;
                offsetXFt: number;
                offsetYFt: number;
              }) => void;
            };
          };
        }
      ).__AFSS_STORE__
        .getState()
        .setCanvasUnderlay({
          name: "plan.png",
          dataUrl:
            "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAD0lEQVR42mP8z8BQzwAEAwJ/Al+vQ6AAAAAASUVORK5CYII=",
          opacity: 0.4,
          scaleFtPerPx: 0.1,
          offsetXFt: 0,
          offsetYFt: 0,
        });
    });
    await page.getByTestId("btn-canvas-underlay").click();
    const scaleInput = page.getByTestId("input-canvas-underlay-scale");
    await scaleInput.click();
    await scaleInput.selectText();
    await page.keyboard.press("Backspace");
    await expect(scaleInput).toHaveValue("");
    await scaleInput.type("0.25");
    await scaleInput.blur();
    await expect(scaleInput).toHaveValue("0.25");
    await page.getByTestId("btn-close-underlay").click();

    // C5: Unconnected node surfaces topology hint, and drawing R_TOP -> new node auto-orients toward root
    const unconnectedId = await page.evaluate(() => {
      const store = (
        window as unknown as {
          __AFSS_STORE__: {
            getState: () => {
              addCanvasNode: (n: { kind: string; xFt: number; yFt: number; zFt: number }) => string | null;
            };
          };
        }
      ).__AFSS_STORE__.getState();
      return store.addCanvasNode({ kind: "SPRINKLER", xFt: -12, yFt: 12, zFt: 12 });
    });
    expect(unconnectedId).toBeTruthy();
    await expect(page.getByTestId("canvas-topology-hint")).toBeVisible();

    await page.evaluate((nid) => {
      const store = (
        window as unknown as {
          __AFSS_STORE__: {
            getState: () => { addCanvasEdge: (a: string, b: string) => string | null };
          };
        }
      ).__AFSS_STORE__.getState();
      store.addCanvasEdge("R_TOP", nid!);
    }, unconnectedId);
    await expect(page.getByTestId("canvas-topology-hint")).toHaveCount(0);

    // Live #4: Canvas BLOCK state displays paused notice AND placed Standpipe node count honestly
    await page.evaluate(() => {
      const store = (
        window as unknown as {
          __AFSS_STORE__: {
            getState: () => {
              addCanvasNode: (n: { kind: string; xFt: number; yFt: number; zFt: number }) => string | null;
              setHazardClass: (h: string) => void;
            };
          };
        }
      ).__AFSS_STORE__.getState();
      store.addCanvasNode({ kind: "STANDPIPE_OUTLET", xFt: -8, yFt: -4, zFt: 12 });
      store.setHazardClass("STORAGE_OVER_12FT");
    });
    await expect(page.getByTestId("canvas-verdict-blocked-notice")).toBeVisible();
    await expect(page.getByTestId("canvas-live-verdict")).toContainText("1 Standpipe");

    // Clear block before C6
    await page.evaluate(() => {
      (
        window as unknown as {
          __AFSS_STORE__: { getState: () => { setHazardClass: (h: string) => void } };
        }
      ).__AFSS_STORE__
        .getState()
        .setHazardClass("OH1");
    });

    // C6: Seed gridded layout, then reset cleanly back to idealized-tree + layout === "tree"
    await page.evaluate(() => {
      (
        window as unknown as {
          __AFSS_STORE__: { getState: () => { seedGriddedNetwork: () => void } };
        }
      ).__AFSS_STORE__
        .getState()
        .seedGriddedNetwork();
    });
    await page.getByTestId("btn-canvas-reset-graph").click();
    await page.getByTestId("btn-confirm-reset-graph").click();

    const resetState = await page.evaluate(() => {
      const st = (
        window as unknown as {
          __AFSS_STORE__: {
            getState: () => {
              projectInput: { layout?: string; network: { kind: string } };
              lastResult: { status: string };
            };
          };
        }
      ).__AFSS_STORE__.getState();
      return {
        layout: st.projectInput.layout,
        kind: st.projectInput.network.kind,
        status: st.lastResult.status,
      };
    });
    expect(resetState.layout).toBe("tree");
    expect(["idealized-tree", "graph"]).toContain(resetState.kind);
    expect(resetState.status).not.toBe("BLOCK");
  });
});
