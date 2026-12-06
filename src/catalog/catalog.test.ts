import { expect, it } from "vitest";
import media from "./media.json";
import models from "./models.json";

it("keeps unique SKUs and valid model references", () => {
  expect(new Set(media.map(item => item.id)).size).toBe(media.length);
  const known = new Set(models.map(model => model.id));
  for (const item of media) {
    expect(item.models.every(id => known.has(id))).toBe(true);
    expect(item.status).toBe("unverified");
  }
});
