import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

async function login(page: Page, email: string, password: string) {
  await page.goto("/admin/login");
  await expect(page.getByRole("link", { name: "bookloop home" }).locator(".wordmark-icon")).toHaveText("b.");
  await expect(page.getByRole("button", { name: "Sign in" })).toHaveClass(/\bprimary-link\b/);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("a seeded profile is publicly readable", async ({ page }) => {
  const response = await page.goto("/bookstores/singapore/sg-paper-garden");
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Paper Garden");
  await expect(page.getByRole("link", { name: "bookloop home" }).locator(".wordmark-icon")).toHaveText("b.");
  await expect(page.getByRole("contentinfo")).toContainText("Made for people who say “just one more book.”");
});

test("About preserves its URL, story, and photo", async ({ page }) => {
  expect((await page.goto("/about.html"))?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("A good bookshop is worth finding.");
  await expect(page.getByRole("link", { name: "About us" })).toHaveAttribute("aria-current", "page");
  const photo = page.getByRole("img", { name: "The three book-loving friends behind bookloop in San Francisco" });
  await expect(photo).toBeVisible();
  await expect.poll(() => photo.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
});

test("Events preserves its URL, illustration, and combined filters", async ({ page }) => {
  expect((await page.goto("/events.html"))?.status()).toBe(200);
  await expect(page.getByRole("link", { name: "Events" })).toHaveAttribute("aria-current", "page");
  await expect(page.locator(".events-hero-doodle svg")).toBeVisible();
  await expect(page.locator(".event-card")).toHaveCount(11);
  await page.getByRole("combobox", { name: "City", exact: true }).selectOption("chicago");
  await expect(page.locator(".event-card")).toHaveCount(4);
  await page.getByRole("button", { name: "Next 7 days" }).click();
  await expect(page.locator(".event-card")).toHaveCount(2);
  await page.getByRole("button", { name: "Readings" }).click();
  await expect(page.locator(".event-card")).toHaveCount(1);
  await expect(page.locator(".event-card")).toContainText("Local voices: an open-mic reading");
});

test("the directory filters by city and search even when map tiles fail", async ({ page }) => {
  await page.route(/https:\/\/[^/]*tile\.openstreetmap\.org\//, route => route.abort());
  await page.goto("/bookstores?city=chicago");
  await expect(page.locator(".store-button").filter({ hasText: /Softcover Social/ })).toBeVisible();
  await expect(page.locator(".store-button").filter({ hasText: /The Paper Garden/ })).toHaveCount(0);
  await page.getByRole("searchbox", { name: "Search bookstores" }).fill("North Star");
  await expect(page.locator(".store-button").filter({ hasText: /North Star Books/ })).toBeVisible();
  await expect(page.locator(".store-button").filter({ hasText: /Softcover Social/ })).toHaveCount(0);
});

test("city cards and bookstore buttons keep the original map interaction", async ({ page }) => {
  await page.route(/https:\/\/[^/]*tile\.openstreetmap\.org\//, route => route.abort());
  await page.goto("/bookstores");
  await expect(page.locator(".hero-book-illustration")).toBeVisible();
  const cities = page.getByRole("group", { name: "Pilot cities" });
  await expect(cities.getByRole("button")).toHaveCount(3);
  await cities.getByRole("button", { name: /Chicago/ }).click();
  await page.locator(".store-button").filter({ hasText: /Softcover Social/ }).click();
  await expect(page.locator(".leaflet-popup")).toContainText("Softcover Social");
  await expect(page.locator(".bookshop-pin-selected")).toHaveAttribute("title", "Softcover Social (sample)");
  await expect(page.getByRole("link", { name: "View bookstore profile" })).toHaveAttribute("href", "/bookstores/chicago/chi-softcover");
  await expect(page.getByRole("link", { name: "View bookstore profile" })).toHaveClass(/\bprimary-link\b/);
  await page.getByRole("button", { name: /Local authors/ }).click();
  await expect(page.getByRole("button", { name: "Remove Local authors filter" })).toBeVisible();
});

test("an authenticated non-admin cannot access editing", async ({ page }) => {
  await login(page, "reader@bookloop.test", "Bookloop-local-reader-123!");
  await expect(page.getByText("This account does not have admin access.")).toBeVisible();
  await page.goto("/admin/bookstores/new");
  await expect(page).toHaveURL(/\/admin\/login(?:\?|$)/);
});

test("an admin can import, publish, archive, and delete a bookstore", async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const slug = "e2e-" + randomUUID();
  const name = "Bookloop Test " + slug.slice(-8);
  const path = "/bookstores/singapore/" + slug;
  const anonymous = await browser.newContext({ baseURL });
  const visitor = await anonymous.newPage();
  await visitor.route(/https:\/\/[^/]*tile\.openstreetmap\.org\//, route => route.abort());

  try {
    await login(page, "admin@bookloop.test", "Bookloop-local-admin-123!");
    await page.getByRole("link", { name: "New bookstore" }).click();
    await page.getByLabel("Name", { exact: true }).fill(name);
    await page.getByRole("combobox", { name: "City", exact: true }).selectOption({ label: "Singapore" });
    await page.getByLabel("Slug").fill(slug);
    await page.getByLabel("Address", { exact: true }).fill("1 Test Lane");
    await page.getByLabel("Latitude").fill("1.29");
    await page.getByLabel("Longitude").fill("103.85");
    const link = page.getByLabel("Google Maps link", { exact: true });
    await link.fill("https://www.google.com/maps/place/Branch/@1,2,15z");
    await page.getByRole("button", { name: "Look up coordinates" }).click();
    await expect(page.getByRole("status").filter({ hasText: "exact pin" })).toBeVisible();
    await expect(page.getByLabel("Latitude")).toHaveValue("1.29");
    await expect(page.getByLabel("Longitude")).toHaveValue("103.85");

    const place = "https://www.google.com/maps/place/Branch/@1,2,15z/data=!8m2!3d1.291!4d103.851";
    await link.fill(place);
    await page.getByRole("button", { name: "Look up coordinates" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Found latitude 1.291, longitude 103.851" })).toBeVisible();
    await expect(page.getByLabel("Latitude")).toHaveValue("1.29");
    await page.getByRole("button", { name: "Use these coordinates" }).click();
    await expect(page.getByLabel("Latitude")).toHaveValue("1.291");
    await expect(page.getByLabel("Longitude")).toHaveValue("103.851");
    await page.getByRole("button", { name: "Create draft" }).click();
    await expect(page).toHaveURL(/\/admin\/bookstores\/(?!new$)[\w-]+/);
    const editPath = page.url();
    expect((await visitor.goto(path))?.status()).toBe(404);

    const previewPath = await page.getByRole("link", { name: "Preview profile" }).getAttribute("href");
    expect(previewPath).toBeTruthy();
    await page.goto(previewPath!);
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();

    await page.goto(editPath);
    await expect(page.getByRole("link", { name: "Open linked place in Google Maps" })).toHaveAttribute("href", place);
    await expect(page.getByLabel("Latitude")).toHaveValue("1.291");
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(async () => {
      expect((await visitor.goto(path))?.status()).toBe(200);
      await expect(visitor.getByRole("heading", { name, exact: true })).toBeVisible();
    }).toPass({ timeout: 10_000 });
    await expect(visitor.getByRole("link", { name: "Directions" })).toHaveAttribute(
      "href", "https://www.google.com/maps/dir/?api=1&destination=1.291%2C103.851",
    );
    await visitor.goto(`/bookstores?city=singapore&q=${encodeURIComponent(name)}`);
    await visitor.locator(".store-button").filter({ hasText: name }).click();
    await expect(visitor.getByRole("link", { name: "View bookstore profile" })).toHaveAttribute("href", path);

    await page.getByRole("button", { name: "Archive", exact: true }).click();
    await expect(async () => {
      expect((await visitor.goto(path))?.status()).toBe(404);
    }).toPass({ timeout: 10_000 });
    const deleteButton = page.getByRole("button", { name: "Delete bookstore" });
    const cancel = page.waitForEvent("dialog").then(dialog => dialog.dismiss());
    await deleteButton.click();
    await cancel;
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    const confirm = page.waitForEvent("dialog").then(dialog => dialog.accept());
    await deleteButton.click();
    await confirm;
    await expect(page.getByRole("status").filter({ hasText: "Bookstore deleted." })).toBeVisible();
    await expect(page.getByRole("link", { name, exact: true })).toHaveCount(0);
    expect((await page.goto(editPath))?.status()).toBe(404);
  } finally {
    await anonymous.close();
  }
});

test("a listing correction receives a receipt and can be resolved privately", async ({ page }) => {
  const message = "Please update this sample listing. Test reference " + randomUUID();
  await page.goto("/bookstores/singapore/sg-paper-garden");
  await page.getByRole("link", { name: "Suggest a listing correction" }).click();
  await expect(page.getByRole("heading", { name: "Contact Us" })).toBeVisible();
  await expect(page.getByText("About the listing for")).toContainText("Paper Garden");
  await expect(page.getByLabel("Topic")).toHaveValue("correction");
  await page.getByLabel("Name", { exact: true }).fill("Local test reader");
  await page.getByLabel("Email", { exact: true }).fill("contact-test@example.test");
  await page.getByLabel("Message", { exact: true }).fill(message);
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByRole("heading", { name: "Message received" })).toBeVisible();

  await page.goto("/admin/contact");
  await expect(page).toHaveURL(/\/admin\/login/);
  await login(page, "admin@bookloop.test", "Bookloop-local-admin-123!");
  await page.getByRole("link", { name: "Contact inbox" }).click();
  const submission = page.getByRole("listitem").filter({ hasText: message });
  await expect(submission).toContainText("Listing: The Paper Garden");
  await submission.getByLabel("Status").selectOption("resolved");
  await submission.getByRole("button", { name: "Save status" }).click();
  await page.getByRole("link", { name: "Resolved", exact: true }).click();
  await expect(submission).toBeVisible();
});
