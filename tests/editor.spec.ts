import { expect, test } from "@playwright/test";

test("edits a label with the keyboard, exports and opens the print dialog", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "__TAURI_INTERNALS__", {
      value: {
        invoke: async (command: string, args?: { destinationId: string; roll: string }) => {
          if (command === "advance_label" && args?.destinationId === "Twin_Turbo" && args.roll === "left") return "Twin_Turbo-1";
          if (command === "save_pdf") return true;
          if (command === "list_destinations") return [{ id: "Twin_Turbo", label: "DYMO Twin Turbo", transport: "local", queue: "Twin_Turbo", mediaIds: ["S0929120"], rolls: ["left", "right"] }];
          throw new Error(command);
        },
      },
    });
  });
  await page.goto("/");
  await expect(page).toHaveTitle("DymoCraft");
  await page.getByRole("button", { name: "Aggiungi testo" }).click();
  await page.getByLabel("Contenuto").fill("Inventario");
  await expect(page.getByLabel("Anteprima etichetta")).toContainText("Inventario");
  await page.getByRole("button", { name: "Testo Inventario" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByLabel("X (mm)", { exact: true })).toHaveValue("2.1");
  await page.getByRole("button", { name: "Annulla modifica" }).click();
  await expect(page.getByLabel("X (mm)", { exact: true })).toHaveValue("2");
  await page.getByRole("button", { name: "Stampa", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Esporta PDF" }).click();
  await expect(page.getByRole("dialog").getByRole("status")).toContainText("PDF esportato");
  await page.getByRole("dialog").getByRole("combobox", { name: /Bobina/ }).selectOption("left");
  await expect(page.getByRole("dialog").getByRole("button", { name: "Stampa prova" })).toBeEnabled();
  await page.getByRole("button", { name: "Avanza etichetta" }).click();
  await expect(page.getByRole("dialog").getByRole("status")).toContainText("Avanzamento inviato");
  await page.getByRole("dialog").getByRole("combobox", { name: /Bobina/ }).selectOption("right");
  await expect(page.getByRole("dialog").getByRole("button", { name: "Stampa prova" })).toBeEnabled();
  await page.getByRole("button", { name: "Chiudi", exact: true }).click();
});

test("browses format silhouettes and previews the selected die cut", async ({ page }) => {
  await page.goto("/");
  const paper = page.getByLabel("Anteprima etichetta").locator(".label-paper");
  await expect(paper).toHaveAttribute("rx", "2000");
  await page.getByRole("button", { name: /Quadrata.*Cambia/ }).click();
  await page.getByRole("searchbox", { name: "Cerca formato" }).fill("30333");
  const candidate = page.getByRole("button", { name: /30333/ });
  await expect(candidate.locator("svg rect")).toHaveCount(2);
  await candidate.click();
  await expect(paper).toHaveCount(2);
  await expect(paper.first()).toHaveAttribute("rx", "1000");
  await page.getByRole("button", { name: "Anteprima", exact: true }).click();
  await expect(paper.first()).toHaveAttribute("rx", "1000");
});

test("finds the EU roll by its DYMO alias and rotates the layout", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Quadrata.*Cambia/ }).click();
  await page.getByRole("searchbox", { name: "Cerca formato" }).fill("11353");
  await page.getByRole("button", { name: /S0722530/ }).click();
  const paper = page.getByLabel("Anteprima etichetta").locator(".label-paper");
  await expect(paper).toHaveCount(2);
  await expect(paper.first()).toHaveAttribute("width", "13000");
  await page.getByRole("button", { name: "Ruota etichetta 90°" }).click();
  await expect(paper.first()).toHaveAttribute("width", "25000");
  await expect(paper.first()).toHaveAttribute("height", "13000");
  await page.getByRole("button", { name: "Anteprima", exact: true }).click();
  await expect(paper.first()).toHaveAttribute("width", "25000");
});

test("drags text across the die cut, snaps it and keeps its column in preview", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Quadrata.*Cambia/ }).click();
  await page.getByRole("searchbox", { name: "Cerca formato" }).fill("11353");
  await page.getByRole("button", { name: /S0722530/ }).click();
  await page.getByRole("button", { name: "Aggiungi testo" }).click();
  await page.getByLabel("Contenuto").fill("Test");
  const canvas = page.getByLabel("Anteprima etichetta");
  const content = canvas.locator("[data-content]");
  const textBox = (await content.boundingBox())!;
  const right = (await canvas.locator(".label-paper").nth(1).boundingBox())!;
  const x = textBox.x + textBox.width / 2;
  const y = textBox.y + textBox.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(right.x + right.width / 2 + 3, right.y + right.height / 2 + 3, { steps: 12 });
  await expect(canvas.locator("[data-alignment-guides] line")).toHaveCount(2);
  await page.mouse.up();
  await expect(content).toHaveAttribute("data-column", "1");
  await expect(canvas.locator("[data-alignment-guides]")).toHaveCount(0);
  await page.getByRole("button", { name: "Anteprima", exact: true }).click();
  await expect(content).toHaveAttribute("data-column", "1");
  await page.getByRole("button", { name: "Anteprima", exact: true }).click();
  await page.getByRole("button", { name: "Annulla modifica" }).click();
  await expect(content).toHaveAttribute("data-column", "0");
});

test("keeps centered text inside the die cut instead of the seam", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Quadrata.*Cambia/ }).click();
  await page.getByRole("searchbox", { name: "Cerca formato" }).fill("30299");
  await page.getByRole("button", { name: /Price Tag/ }).click();
  await page.getByRole("button", { name: "Ruota etichetta 90°" }).click();
  await page.getByRole("button", { name: "Aggiungi testo" }).click();
  await page.getByLabel("Contenuto").fill("Test");
  const canvas = page.getByLabel("Anteprima etichetta");
  const content = canvas.locator("[data-content]").first();
  const papers = canvas.locator(".label-paper");
  const first = (await papers.nth(0).boundingBox())!;
  let box = (await content.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2, { steps: 10 });
  await page.mouse.up();
  box = (await content.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(first.x - 1);
  expect(box.x + box.width).toBeLessThanOrEqual(first.x + first.width + 1);
  expect(Math.abs(box.x + box.width / 2 - (first.x + first.width / 2))).toBeLessThan(2);

  await expect(canvas.locator(".die-seams line")).toHaveCount(1);
  const seam = (await canvas.locator(".die-seams line").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(seam.x, seam.y + 40, { steps: 10 });
  await page.mouse.up();
  box = (await content.boundingBox())!;
  const second = (await papers.nth(1).boundingBox())!;
  const die = box.x >= second.x - 1 ? second : first;
  expect(box.x).toBeGreaterThanOrEqual(die.x - 1);
  expect(box.x + box.width).toBeLessThanOrEqual(die.x + die.width + 1);
});
