import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import {
  runBusinessChecks,
  runClickLatency,
  runFallbackChecks,
  runLifecycleCheck,
  runOwnershipChecks,
} from "./browserChecks.mjs";

// 可传入已安装的 Playwright package.json 与浏览器路径；不安装任何包。
const require = createRequire(process.argv[2] || import.meta.url);
const { chromium } = require("playwright");
const browser = await chromium.launch({
  headless: false,
  ...(process.argv[3] ? { executablePath: process.argv[3] } : {}),
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
});
const page = await context.newPage();
try {
  const run = process.argv[4] === "lifecycle" ? runLifecycleCheck
    : process.argv[4] === "clicks" ? runClickLatency
      : process.argv[4] === "ownership" ? runOwnershipChecks
        : process.argv[4] === "fallback" ? runFallbackChecks : runBusinessChecks;
  const result = await run(page, fileURLToPath(new URL("./evidence", import.meta.url)));
  console.log(JSON.stringify(result, null, 2));
  if (result.failed.length) process.exitCode = 1;
} catch (error) {
  console.error(error);
  await page.screenshot({ path: fileURLToPath(new URL("./evidence/browser-failure.png", import.meta.url)) });
  process.exitCode = 1;
} finally {
  await browser.close();
}
