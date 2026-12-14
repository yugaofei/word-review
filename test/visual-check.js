import path from "node:path";
import fs from "node:fs";
import { chromium } from "playwright-core";

const url = process.env.APP_URL || "http://localhost:3000/";
fs.mkdirSync(path.resolve("test-output"), { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/snap/bin/chromium", headless: true });

async function capture(name, viewport, flow) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, serviceWorkers: "block" });
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.Audio = class {
      play() { this.onplaying?.(); return Promise.resolve(); }
      pause() {}
    };
  });
  const errors = [];
  const reviewItems = [
    { id: "90001", item_type: "word", prompt: "兔子", answer: "rabbit", speakText: "rabbit", unit_name: "视觉测试" },
    { id: "90002", item_type: "word", prompt: "仓鼠", answer: "hamster", speakText: "hamster", unit_name: "视觉测试" }
  ];
  await page.route("**/vendor/lucide/lucide.js", (route) => route.fulfill({
    contentType: "application/javascript",
    body: fs.readFileSync(path.resolve("node_modules/lucide/dist/umd/lucide.js"))
  }));
  await page.route("**/api/me", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({ role: "parent", authDisabled: true })
  }));
  await page.route("**/api/items", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify(reviewItems.map((item) => ({ ...item, content: item.answer, translation: item.prompt, stage: 0, notes: "", created_at: "2026-09-14T12:00:00.000Z" })))
  }));
  await page.route("**/api/dashboard", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({ total: 172, due: 128, due_available: 128, daily_limit: 15, daily_remaining: name === "ipad-home-done" ? 0 : 15, reviewed_today: name === "ipad-home-done" ? 15 : 0, mastered: 8, needs_practice: 12, reviewed_week: 40 })
  }));
  await page.route("**/api/review/session?*", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({ mode: "daily", items: reviewItems, dailyLimit: 15, dailyRemaining: 2 })
  }));
  await page.route("**/api/review/history", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({ sessions: [{ id: "sample", mode: "daily", reviewedAt: "2026-09-14T12:30:00.000Z", items: [
      { id: "1", itemType: "word", content: "rabbit", translation: "兔子", rating: "good", oldStage: 0, newStage: 1, audioUsed: true },
      { id: "2", itemType: "word", content: "small", translation: "小的", rating: "easy", oldStage: 1, newStage: 3, audioUsed: false }
    ] }] })
  }));
  await page.route("**/api/progress/items?*", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({ filter: "mastered", items: reviewItems.map((item, index) => ({
      id: item.id, item_type: "word", content: item.answer, translation: item.prompt,
      unit_name: "视觉测试", stage: 4 + index, next_review: "2026-09-28", lapse_count: 0,
      last_rating: index ? "easy" : "good", last_audio_used: index === 0
    })) })
  }));
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("response", (response) => {
    if (response.status() >= 400 && !response.url().includes(".well-known/appspecific")) {
      errors.push(`${response.status()} ${response.url()}`);
    }
  });
  await page.goto(url, { waitUntil: "networkidle" });
  await flow(page);
  const layout = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth }));
  if (layout.width !== viewport.width) errors.push(`viewport expected ${viewport.width}, received ${layout.width}`);
  if (layout.scrollWidth > layout.width + 1) errors.push(`horizontal overflow ${layout.scrollWidth} > ${layout.width}`);
  await page.screenshot({ path: path.resolve(`test-output/${name}.png`), fullPage: true });
  if (errors.length) throw new Error(`${name}: ${errors.join(" | ")}`);
  await context.close();
}

await capture("ipad-home", { width: 1024, height: 1366 }, async (page) => {
  await page.getByRole("heading", { name: /准备好|今天的任务/ }).waitFor();
});

await capture("ipad-home-done", { width: 1024, height: 1366 }, async (page) => {
  const extra = page.getByRole("button", { name: "再复习一组" }).last();
  await extra.waitFor();
  if (await extra.isDisabled()) throw new Error("extra review is disabled after daily work");
});

await capture("ipad-progress", { width: 1024, height: 1366 }, async (page) => {
  await page.getByRole("button", { name: "查看稳定掌握内容" }).click();
  await page.getByRole("heading", { name: "稳定掌握" }).waitFor();
});

await capture("ipad-review", { width: 1024, height: 1366 }, async (page) => {
  await page.getByRole("button", { name: "开始", exact: true }).click();
  await page.getByRole("button", { name: "返回主页" }).waitFor();
  await page.locator("#audio-hint").click();
  await page.getByText(/已听提示/).first().waitFor();
  while (true) {
    const next = page.locator("#next");
    const label = await next.innerText();
    await next.click();
    if (label.includes("开始批改")) break;
  }
  await page.getByRole("heading", { name: "一起批改" }).waitFor();
  await page.getByRole("button", { name: "返回主页" }).waitFor();
  if (!(await page.getByRole("button", { name: /又快又准/ }).first().isDisabled())) throw new Error("audio-assisted item still allows easy rating");
  await page.getByRole("button", { name: /没写出来/ }).first().click();
});

await capture("ipad-history", { width: 1024, height: 1366 }, async (page) => {
  await page.getByRole("button", { name: "记录", exact: true }).click();
  await page.getByRole("heading", { name: "复习记录" }).waitFor();
  await page.getByText("用过发音").waitFor();
  const rating = page.getByLabel("调整 rabbit 的掌握情况");
  await rating.waitFor();
  const easyDisabled = await rating.locator('option[value="easy"]').isDisabled();
  if (!easyDisabled) throw new Error("audio-assisted history allows easy correction");
});

await capture("mobile-review", { width: 390, height: 844 }, async (page) => {
  await page.getByRole("button", { name: "开始", exact: true }).click();
  while (true) {
    const next = page.locator("#next");
    const label = await next.innerText();
    await next.click();
    if (label.includes("开始批改")) break;
  }
  await page.getByRole("heading", { name: "一起批改" }).waitFor();
});

await capture("mobile-admin", { width: 390, height: 844 }, async (page) => {
  await page.getByRole("button", { name: "内容", exact: true }).click();
  await page.getByRole("heading", { name: "学习内容" }).waitFor();
});

await browser.close();
console.log("Visual checks completed without browser errors");
