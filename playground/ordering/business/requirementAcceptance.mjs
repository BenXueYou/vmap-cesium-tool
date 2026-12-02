import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import * as fs from "node:fs/promises";
import { runBusinessChecks } from "./browserChecks.mjs";

// 截图需求验收独立留证，不修改产品实现或覆盖前轮证据。
const require = createRequire(process.argv[2]);
const { chromium } = require("playwright");
const directory = fileURLToPath(new URL("./evidence/requirements-adjusted-2026-12-02/", import.meta.url));
await fs.mkdir(directory, { recursive: true });
const browser = await chromium.launch({ executablePath: process.argv[3], headless: false });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await context.newPage();
try {
  const regression = await runBusinessChecks(page, directory);
  await page.goto("http://127.0.0.1:7890/playground/ordering/business.html?acceptance=1");
  await page.waitForFunction(() => window.businessPilot?.readImageUpdates().length === 8 &&
    window.businessPilot.readImageUpdates().every((item) => item.result === "draw-submitted"));
  await page.waitForFunction(() => window.businessPilot.viewer.scene.globe.tilesLoaded);
  const actual = await page.evaluate(() => {
    const pilot = window.businessPilot;
    return {
      status: pilot.ordering.getStatus(),
      entries: pilot.ordering.entries.map((entry) => ({
        name: entry.entity.name,
        layer: entry.layerOrder,
        priority: entry.pickPriority,
        index: entry.orderIndex,
        group: entry.interaction?.group,
        kind: entry.entity.billboard ? "billboard" : entry.entity.label ? "label"
          : entry.entity.polyline ? "polyline" : entry.entity.polygon ? "polygon" : "ellipse",
      })),
    };
  });
  await page.screenshot({ path: `${directory}/01-original-scene.png` });
  // 只移动验收浏览器内的实体制造交叉，不调整层级、材质或高度。
  const crossing = await page.evaluate(async () => {
    const Cesium = await import("/node_modules/.vite/deps/cesium.js");
    const pilot = window.businessPilot;
    const viewer = pilot.viewer;
    const flyer = viewer.entities.values.find((entity) => entity.name === "飞手701");
    const oldPosition = flyer.position.getValue(viewer.clock.currentTime);
    const height = Cesium.Cartographic.fromCartesian(oldPosition).height;
    const target = Cesium.Cartesian3.fromDegrees(116.391156, 39.907896, height);
    flyer.position = new Cesium.ConstantPositionProperty(target);
    viewer.scene.requestRender();
    return { flyerId: flyer.id, height, position: [116.391156, 39.907896] };
  });
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${directory}/02-trajectory-crosses-pilot.png` });
  const source = await fs.readFile(fileURLToPath(new URL("./pilot.ts", import.meta.url)), "utf8");
  const symbolLayers = [...source.matchAll(/(aircraft|pilot) = symbols\.addIcon\(\{[\s\S]*?layerOrder: (\d+)/g)]
    .map((match) => ({ symbol: match[1], layer: Number(match[2]) }));
  const deviceLayer = actual.entries.find((entry) => entry.group === "device").layer;
  const rangeLayer = actual.entries.find((entry) => entry.group === "range").layer;
  // 区域由第二个公共服务持有，不在控制会话的自有entries中。
  const areaLayer = Number(source.match(/const area = overlays\.addPolygon\(\{[\s\S]*?layerOrder: (-?\d+)/)[1]);
  const trajectoryLayer = actual.entries.find((entry) => entry.group === "trajectory").layer;
  const pilotLayer = symbolLayers.find((entry) => entry.symbol === "pilot").layer;
  const aircraftLayer = symbolLayers.find((entry) => entry.symbol === "aircraft").layer;
  const result = {
    date: "2026-12-02",
    criterion: "用户附件：底图 < 告警区域 < 工作半径/范围 < 离线设备 < 在线设备 < 飞手 < 轨迹 < 当前无人机 < 交互浮层",
    verdict: "",
    relations: [
      { requirement: "范围高于告警区域", pass: rangeLayer > areaLayer, actual: { rangeLayer, areaLayer } },
      { requirement: "设备点位高于设备范围", pass: deviceLayer > rangeLayer, actual: { deviceLayer, rangeLayer } },
      { requirement: "飞手高于设备", pass: pilotLayer > deviceLayer, actual: { pilotLayer, deviceLayer } },
      { requirement: "轨迹高于飞手", pass: trajectoryLayer > pilotLayer, actual: { trajectoryLayer, pilotLayer } },
      { requirement: "当前无人机高于轨迹", pass: aircraftLayer > trajectoryLayer, actual: { aircraftLayer, trajectoryLayer } },
    ],
    symbolLayers,
    actual,
    crossing,
    regression,
    note: "31项旧目标回归不能替代附件层序；REQ-DETECT-0003全文未提供，跨类型交互顺序等按附件不新增规则。",
  };
  result.verdict = result.relations.every((item) => item.pass) && !regression.failed.length
    ? "已执行层序与交互检查通过，未提供的关联规范仍待确认" : "不通过";
  await fs.writeFile(`${directory}/requirements-results.json`, JSON.stringify(result, null, 2));
  console.log(JSON.stringify({
    verdict: result.verdict,
    relations: result.relations,
    regression: { total: regression.total, failed: regression.failed },
    directory,
  }, null, 2));
} finally {
  await browser.close();
}
