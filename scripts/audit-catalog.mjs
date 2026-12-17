import { chromium, devices } from "@playwright/test";

const url = process.argv[2] || "https://kit.volupai.com/ferramentas/";
const browser = await chromium.launch();
try {
  for (const [name, device] of [["mobile", devices["Pixel 7"]], ["desktop", devices["Desktop Chrome"]]]) {
    const context = await browser.newContext(device), page = await context.newPage(), errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
    page.on("response", response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
    await page.addInitScript(() => {
      window.layoutShifts = [];
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) if (!entry.hadRecentInput) {
          window.layoutShifts.push({ value: entry.value, sources: entry.sources.map(source => ({ tag: source.node?.tagName, class: source.node?.className, previous: source.previousRect.toJSON(), current: source.currentRect.toJSON() })) });
        }
      }).observe({ type: "layout-shift", buffered: true });
    });
    await page.goto(url, { waitUntil: "networkidle" });
    await page.waitForTimeout(1500);
    console.log(JSON.stringify({ name, shifts: await page.evaluate(() => window.layoutShifts), errors }, null, 2));
    await context.close();
  }
} finally { await browser.close(); }
