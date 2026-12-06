import { describe, expect, it } from "vitest";
import { clampOrigin, snapAxis } from "./snap";

describe("clampOrigin", () => {
  it("keeps the content inside the die cut", () => {
    expect(clampOrigin(5774, [0, 2917, 5834], 9525)).toBe(3691);
    expect(clampOrigin(-500, [0, 2917, 5834], 9525)).toBe(0);
    expect(clampOrigin(2000, [0, 2917, 5834], 9525)).toBe(2000);
  });

  it("accounts for rotated content bounds", () => {
    expect(clampOrigin(7000, [-1000, 0, 2000], 6000)).toBe(4000);
  });

  it("pins content wider than the die cut to the leading edge", () => {
    expect(clampOrigin(1000, [0, 6000, 12000], 9525)).toBe(0);
  });
});

describe("snapAxis", () => {
  it("chooses the nearest guide within tolerance", () => {
    expect(snapAxis(4800, [0, 500, 1000], [4762, 9525], 200)).toEqual({ delta: -38, guide: 4762 });
  });

  it("ignores guides outside tolerance", () => {
    expect(snapAxis(5000, [0, 500, 1000], [4762], 100)).toBeUndefined();
  });
});
