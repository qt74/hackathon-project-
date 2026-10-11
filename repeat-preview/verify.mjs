import pw from "/opt/node-tools/node_modules/playwright/index.js";
const { chromium } = pw;
const file = "file://" + process.argv[2];
const out = process.argv[3];
const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" }).catch(() => chromium.launch());
const errors = [];
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const p = await ctx.newPage();
p.on("pageerror", (e) => errors.push("pageerror: " + e.message));
p.on("console", (m) => m.type() === "error" && errors.push("console: " + m.text()));
await p.goto(file, { waitUntil: "networkidle" });
await p.waitForTimeout(600);

const ov = () => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const info = {};
info.title = await p.title();
info.h1count = await p.locator("h1").count();
info.heroAlt = await p.locator("h1 img").getAttribute("alt");
info.serviceModes = await p.locator("#how-to-order li h3").count();
info.serviceModeNames = await p.locator("#how-to-order li h3").allInnerTexts();
info.overflow390 = await ov();
info.heroLead = await p.getByText("repeat is a local Qatari brand.").first().isVisible();
info.heroBody = await p.getByText("Everything is freshly made at home, with high-quality ingredients.").first().isVisible();
info.pillars = await p.getByText(/Local Qatari brand|Freshly made at home|High-quality ingredients/).count();
await p.evaluate(async () => {
  window.scrollTo(0, document.body.scrollHeight);
  await new Promise((r) => setTimeout(r, 400));
  window.scrollTo(0, 0);
  await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
});
await p.waitForTimeout(400);
info.pendingOnHome = await p.locator(".pending-block").count();
info.photosLoaded = await p.evaluate(() => [...document.images].filter(i => i.naturalWidth > 0).length);
info.photosNotLoaded = await p.evaluate(() => [...document.images].filter(i => i.naturalWidth === 0).length);
info.photosOnHome = await p.locator('img[src^="data:image/webp"]').count();
info.brokenImages = await p.evaluate(() => [...document.images].filter(i => i.complete && i.naturalWidth === 0).length);
await p.screenshot({ path: `${out}/m01-home-en.png`, fullPage: true });

await p.setViewportSize({ width: 320, height: 800 }); await p.waitForTimeout(300);
info.overflow320 = await ov();
await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(200);

// Menu page
await p.getByRole("button", { name: /Open menu/i }).click();
await p.getByRole("link", { name: "Menu", exact: true }).first().click();
await p.waitForTimeout(600);
info.menuH1 = await p.locator("h1").first().innerText();
info.sectionHeadings = await p.locator("main section[id^='sec-'] h2").allInnerTexts();
info.dishes = await p.locator("main section[id^='sec-'] > ul > li").count();
info.unavailable = await p.getByText("Unavailable today").count();
info.photosOnMenu = await p.locator('main img[src^="data:image/webp"]').count();
info.brokenOnMenu = await p.evaluate(() => [...document.images].filter(i => i.complete && i.naturalWidth === 0).length);
await p.screenshot({ path: `${out}/m02-menu.png` });

// Dietary filter
await p.selectOption("#diet", "noNuts");
await p.waitForTimeout(400);
info.itemsWithoutNuts = await p.locator("main section[id^='sec-'] > ul > li").count();
info.nutBadgesShown = await p.locator("main section[id^='sec-'] li .diet-badge").filter({ hasText: /^N$/ }).count();
await p.selectOption("#diet", "vegan");
await p.waitForTimeout(400);
info.itemsVegan = await p.locator("main section[id^='sec-'] > ul > li").count();
await p.selectOption("#diet", "all");
// Search
await p.fill("#q", "Item 05");
await p.waitForTimeout(400);
info.dishesSearch = await p.locator("main section[id^='sec-'] > ul > li").count();
await p.fill("#q", "zzzz");
await p.waitForTimeout(400);
info.noResultsShown = await p.getByText("No items match.").isVisible();
await p.fill("#q", "");
await p.waitForTimeout(300);
info.portionPrices = await p.locator("main section[id^='sec-'] li li").count();
info.preOrderMarks = await p.getByText("Pre-order", { exact: true }).count();
info.fromLabels = await p.getByText("From", { exact: true }).count();
await p.fill("#q", "");
await p.waitForTimeout(300);
await p.screenshot({ path: `${out}/m03-menu-filtered.png` });

// Arabic
await p.getByRole("button", { name: /Switch to Arabic/i }).click();
await p.waitForTimeout(600);
info.dir = await p.evaluate(() => document.documentElement.dir);
info.overflowAr = await ov();
info.arSections = await p.locator("main section[id^='sec-'] h2").allInnerTexts();
await p.screenshot({ path: `${out}/m04-menu-ar.png` });

const p2 = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
await p2.goto(file, { waitUntil: "networkidle" });
await p2.waitForTimeout(600);
await p2.screenshot({ path: `${out}/m05-desktop.png` });

console.log(JSON.stringify(info, null, 2));
console.log("ERRORS:", errors.length ? errors : "none");
await b.close();
