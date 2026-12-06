// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getPlatformCapabilities,
  isTauriRuntime,
  listDestinations,
  loadOffsetConfig,
  removeImageBackground,
  resetCapabilitiesCache,
  saveOffsetConfig,
  submitPrintJob,
} from "./commands";

describe("platform commands (WebApp mode)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetCapabilitiesCache();
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  });

  it("detects non-Tauri runtime when __TAURI_INTERNALS__ is absent", () => {
    expect(isTauriRuntime()).toBe(false);
  });

  it("fetches /api/capabilities in WebApp mode", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({ platform: "web", supportsBackgroundRemoval: false, webUiEnabled: true }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const caps = await getPlatformCapabilities();
    expect(caps.platform).toBe("web");
    expect(caps.supportsBackgroundRemoval).toBe(false);
    expect(fetchMock).toHaveBeenCalledWith("/api/capabilities", expect.any(Object));
  });

  it("routes listDestinations, submitPrintJob, and offsets to /api/*", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ jobId: "job-42" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ content: "{}" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    expect(await listDestinations()).toEqual([]);
    expect(await submitPrintJob("DymoCraft_Right", "right", 25000, 25000, new Uint8Array([37, 80, 68, 70, 45]))).toBe("job-42");
    expect(await loadOffsetConfig()).toBe("{}");
    await saveOffsetConfig("{}");
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("rejects removeImageBackground in WebApp mode", async () => {
    await expect(removeImageBackground(new Uint8Array([1, 2, 3]))).rejects.toThrow("macOS");
  });
});
