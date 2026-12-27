// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DefaultApp, { App } from "../../src/App";
import { useAFSSStore } from "../../src/store/useAFSSStore";

const FORBIDDEN_BUTTON_WORDS = /\b(calculate|submit|run)\b/i;
const FORBIDDEN_CLOUD_WORDS = /\b(cloud sync|sign in|sign-in|log in|login|pc transfer)\b/i;

function assertAllButtonsCompliant(container: HTMLElement) {
  const buttons = Array.from(container.querySelectorAll("button"));
  expect(buttons.length).toBeGreaterThan(0);
  for (const btn of buttons) {
    const label = `${btn.textContent ?? ""} ${btn.getAttribute("aria-label") ?? ""}`.trim();
    expect(label, `GM-51 violation on button: "${label}"`).not.toMatch(FORBIDDEN_BUTTON_WORDS);
    expect(label, `GM-58 offline violation on button: "${label}"`).not.toMatch(FORBIDDEN_CLOUD_WORDS);
  }
}

describe("v5 Mobile Shell & Quick Compute (T5-P3-E)", () => {
  beforeEach(() => {
    if (window.localStorage && typeof window.localStorage.clear === "function") {
      window.localStorage.clear();
    }
    const store = useAFSSStore.getState();
    store.resetAllToDefaults();
    store.setAppMode("HOME");
    store.dismissToast();
    store.closeConfirmDialog();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("exports named App and default App identically and cold-loads on HOME inside mobile-viewport-frame", () => {
    expect(DefaultApp).toBe(App);

    const { container } = render(React.createElement(App));

    expect(screen.getByTestId("mobile-viewport-frame")).toBeInTheDocument();
    expect(screen.getByTestId("home-launcher")).toBeInTheDocument();
    expect(screen.getByTestId("launch-quick-compute-btn")).toBeInTheDocument();
    expect(screen.getByTestId("launch-floor-plan-btn")).toBeInTheDocument();
    expect(screen.queryByTestId("quick-compute-view")).toBeNull();
    expect(screen.queryByTestId("floor-plan-placeholder")).toBeNull();
    expect(screen.queryByTestId("mobile-back-home-btn")).toBeNull();

    assertAllButtonsCompliant(container);
  });

  it("switches to QuickComputeView with no Floor Plan or BOQ controls and returns cleanly to Home", () => {
    const { container } = render(React.createElement(App));

    fireEvent.click(screen.getByTestId("launch-quick-compute-btn"));

    expect(useAFSSStore.getState().appMode).toBe("QUICK_COMPUTE");
    expect(screen.getByTestId("quick-compute-view")).toBeInTheDocument();
    expect(screen.getByTestId("quick-save-snapshot-btn")).toBeInTheDocument();
    expect(screen.getByTestId("quick-export-pdf-btn")).toBeInTheDocument();
    expect(screen.getByTestId("mobile-mode-pill")).toHaveTextContent("Quick Compute");

    // No Floor Plan / BOQ controls visible inside Quick Compute
    expect(screen.queryByTestId("floor-plan-placeholder")).toBeNull();
    expect(screen.queryByTestId("launch-floor-plan-btn")).toBeNull();
    const quickViewText = screen.getByTestId("quick-compute-view").textContent ?? "";
    expect(quickViewText).not.toMatch(/\bBOQ\b/);
    expect(quickViewText).not.toMatch(/\bProgram of Works\b/i);

    assertAllButtonsCompliant(container);

    // Back to Home returns cleanly
    fireEvent.click(screen.getByTestId("mobile-back-home-btn"));
    expect(useAFSSStore.getState().appMode).toBe("HOME");
    expect(screen.getByTestId("home-launcher")).toBeInTheDocument();
    expect(screen.queryByTestId("quick-compute-view")).toBeNull();
  });

  it("routes FLOOR_PLAN mode to placeholder card and returns to Home cleanly", () => {
    const { container } = render(React.createElement(App));

    fireEvent.click(screen.getByTestId("launch-floor-plan-btn"));

    expect(useAFSSStore.getState().appMode).toBe("FLOOR_PLAN");
    expect(screen.getByTestId("floor-plan-placeholder")).toBeInTheDocument();
    expect(screen.getByTestId("mobile-mode-pill")).toHaveTextContent("Floor Plan");
    assertAllButtonsCompliant(container);

    fireEvent.click(screen.getByTestId("floor-plan-placeholder-back-btn"));
    expect(useAFSSStore.getState().appMode).toBe("HOME");
    expect(screen.getByTestId("home-launcher")).toBeInTheDocument();
  });

  it("renders Confirm dialog and invokes cancel/confirm callbacks cleanly", () => {
    const onConfirm = vi.fn();
    render(React.createElement(App));

    act(() => {
      useAFSSStore.getState().openConfirmDialog({
        title: "Delete Local Snapshot",
        message: "Remove this saved snapshot from this device?",
        confirmLabel: "Confirm",
        cancelLabel: "Cancel",
        destructive: true,
        onConfirm,
      });
    });

    expect(screen.getByTestId("mobile-confirm-dialog")).toBeInTheDocument();
    expect(screen.getByText("Delete Local Snapshot")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("mobile-confirm-cancel-btn"));
    expect(screen.queryByTestId("mobile-confirm-dialog")).toBeNull();
    expect(onConfirm).not.toHaveBeenCalled();

    act(() => {
      useAFSSStore.getState().openConfirmDialog({
        title: "Delete Local Snapshot",
        message: "Remove this saved snapshot from this device?",
        confirmLabel: "Confirm",
        cancelLabel: "Cancel",
        destructive: true,
        onConfirm,
      });
    });

    fireEvent.click(screen.getByTestId("mobile-confirm-accept-btn"));
    expect(screen.queryByTestId("mobile-confirm-dialog")).toBeNull();
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("renders Undo toast banner and invokes Undo callback and dismiss control cleanly", () => {
    const onUndo = vi.fn();
    render(React.createElement(App));

    act(() => {
      useAFSSStore.getState().showToast({
        message: "Removed draft entry.",
        tone: "info",
        undoLabel: "Undo",
        onUndo,
      });
    });

    expect(screen.getByTestId("mobile-toast-banner")).toBeInTheDocument();
    expect(screen.getByText("Removed draft entry.")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("mobile-toast-undo-btn"));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("mobile-toast-banner")).toBeNull();

    act(() => {
      useAFSSStore.getState().showToast({
        message: "Saved offline.",
        tone: "success",
      });
    });

    expect(screen.getByTestId("mobile-toast-banner")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("mobile-toast-close-btn"));
    expect(screen.queryByTestId("mobile-toast-banner")).toBeNull();
  });
});
