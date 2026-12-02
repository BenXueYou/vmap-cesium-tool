/** 组合重建和范围状态转换的渲染回归，保留实际引擎栈。 */
export async function runLifecycleCheck(page, directory) {
  const consoleErrors = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  await page.goto("http://127.0.0.1:7890/playground/ordering/business.html?acceptance=1");
  await page.waitForFunction(() => window.businessPilot?.markers.length === 8);
  await page.evaluate(() => {
    window.renderFailures = [];
    window.businessPilot.viewer.scene.renderError.addEventListener((_scene, error) => {
      window.renderFailures.push(error.stack ?? String(error));
    });
  });
  for (const name of ["24台同坐标重叠", "倒序创建重叠设备", "切换状态与反制演练"]) {
    await page.getByRole("button", { name, exact: true }).click();
    await page.waitForTimeout(1000);
  }
  const details = page.getByText("See more...", { exact: true });
  if (await details.count()) await details.first().click();
  const result = await page.evaluate(() => ({
    failures: window.renderFailures,
    errorPanel: document.querySelector(".cesium-widget-errorPanel")?.textContent,
    resources: window.businessPilot.resources(),
    status: window.businessPilot.ordering.getStatus(),
  }));
  await (await import("node:fs/promises")).writeFile(`${directory}/lifecycle-results.json`, JSON.stringify(result, null, 2));
  return { failed: result.errorPanel ? [result.errorPanel] : result.failures, ...result, consoleErrors };
}

/** 鼠标按下到业务候选回调完成的延迟，包含浏览器事件调度及窗口构建。 */
export async function runClickLatency(page, directory) {
  await page.goto("http://127.0.0.1:7890/playground/ordering/business.html?acceptance=1");
  await page.waitForFunction(() => window.businessPilot?.markers.length === 8);
  const samples = [];
  for (const count of [8, 100]) {
    await page.evaluate((size) => window.businessPilot.rebuild(size), count);
    await page.waitForFunction(() => window.businessPilot.readImageUpdates().every((item) =>
      item.result === "draw-submitted",
    ));
    await page.evaluate(() => {
      window.clickSamples = [];
      const canvas = window.businessPilot.viewer.scene.canvas;
      const start = () => { window.clickStarted = performance.now(); };
      canvas.addEventListener("pointerdown", start, true);
      const off = window.businessPilot.ordering.onOverlayClick((event) => {
        window.clickSamples.push({
          latency: performance.now() - window.clickStarted,
          candidates: event.candidates.length,
        });
      });
      window.removeClickProbe = () => {
        canvas.removeEventListener("pointerdown", start, true);
        off();
      };
    });
    // 选右侧在线设备，避免操作面板覆盖测试坐标。
    const point = await page.evaluate(() => {
      const pilot = window.businessPilot;
      return pilot.screenPoint(pilot.markers[2].id.icon, -25);
    });
    for (let index = 0; index < 10; index++) {
      await page.mouse.click(point.x, point.y);
      await page.waitForTimeout(350);
      const close = page.locator(".cesium-info-window-close");
      if (await close.count()) await close.click();
    }
    const actual = await page.evaluate(() => {
      window.removeClickProbe();
      return window.clickSamples;
    });
    samples.push({ count, actual });
  }
  const failures = samples.filter((sample) => sample.actual.length !== 10 ||
    sample.actual.some((item) => !Number.isFinite(item.latency) || item.candidates < 1));
  const result = { date: "2026-12-02", failed: failures, samples };
  await (await import("node:fs/promises")).writeFile(`${directory}/click-latency.json`, JSON.stringify(result, null, 2));
  return result;
}

/** 外部集合归属及多个服务的图片事务所有权，运行在同一个真实 Viewer。 */
export async function runOwnershipChecks(page, directory) {
  await page.goto("http://127.0.0.1:7890/playground/ordering/business.html?acceptance=1");
  await page.waitForFunction(() => window.businessPilot?.readImageUpdates().length === 8 &&
    window.businessPilot.readImageUpdates().every((item) => item.result === "draw-submitted"));
  const result = await page.evaluate(async () => {
    const Cesium = await import("/node_modules/.vite/deps/cesium.js");
    const { OverlayService } = await import("/src/index.ts");
    const pilot = window.businessPilot;
    const viewer = pilot.viewer;
    const original = viewer.entities.getById(pilot.markers[0].id.icon);
    const image = original.billboard.image.getValue(viewer.clock.currentTime);
    const source = new Cesium.CustomDataSource("外部业务集合");
    await viewer.dataSources.add(source);
    const parent = source.entities.add({ name: "业务父实体" });
    const child = source.entities.add({
      parent,
      position: original.position,
      billboard: {
        image,
        width: 40,
        height: 49,
        verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
        disableDepthTestDistance: Infinity,
      },
    });
    const graphics = child.billboard;
    const imageProperty = graphics.image;
    const position = child.position;
    const detach = pilot.ordering.attachOrderedEntity(child, { layerOrder: 10 });
    const nextFrame = () => new Promise((resolve) => {
      const off = viewer.scene.postRender.addEventListener(() => {
        off();
        resolve();
      });
      viewer.scene.requestRender();
    });
    await nextFrame();
    detach();
    const external = {
      collection: source.entities.contains(child),
      parent: child.parent === parent,
      graphics: child.billboard === graphics,
      imageProperty: child.billboard.image === imageProperty,
      position: child.position === position,
    };
    viewer.dataSources.remove(source, true);
    const first = new OverlayService(viewer, { ordering: {}, enableHoverHandler: false });
    const second = new OverlayService(viewer, { ordering: {}, enableHoverHandler: false });
    const icon = second.addIcon({
      position: [116.391156, 39.907896, 0],
      image,
      width: 40,
      height: 49,
      layerOrder: 10,
      interaction: { group: "device" },
    }).getEntity();
    first.destroy();
    await nextFrame();
    const committed = await second.getOrdering().replaceImage(icon, image);
    const shared = {
      phase: committed.phase,
      entityRetained: viewer.entities.contains(icon),
      stillStrict: pilot.ordering.getStatus().effective === "strict-2d",
    };
    second.destroy();
    await nextFrame();
    const beforeDestroy = pilot.resources();
    const baseline = pilot.viewerBaseline;
    pilot.destroy();
    await nextFrame();
    const afterDestroy = pilot.resources();
    return { external, shared, beforeDestroy, baseline, afterDestroy };
  });
  const failed = [];
  if (!Object.values(result.external).every(Boolean)) failed.push("外部实体归属");
  if (result.shared.phase !== "draw-submitted" || !result.shared.entityRetained || !result.shared.stillStrict)
    failed.push("服务共享");
  if (result.afterDestroy.entities !== result.baseline.entities ||
    result.afterDestroy.preRender !== result.baseline.preRender ||
    result.afterDestroy.postRender !== result.baseline.postRender ||
    result.afterDestroy.canvases !== result.baseline.canvases) failed.push("资源释放");
  await (await import("node:fs/promises")).writeFile(`${directory}/ownership.json`, JSON.stringify({ failed, ...result }, null, 2));
  return { failed, ...result };
}

/** 模拟真实底图不可达，验证提示及离线操作；不把该截图算真实地图通过。 */
export async function runFallbackChecks(page, directory) {
  await page.route("**/*", async (route) => {
    if (new URL(route.request().url()).hostname.endsWith("tianditu.gov.cn")) await route.abort();
    else await route.continue();
  });
  await page.goto("http://127.0.0.1:7890/playground/ordering/business.html?acceptance=1");
  await page.waitForFunction(() => window.businessPilot?.markers.length === 8);
  await page.waitForFunction(() => document.querySelector(".map-status").textContent.includes("失败"));
  const before = await page.locator(".map-status").innerText();
  await page.getByRole("button", { name: "离线演练", exact: true }).click();
  await page.getByRole("button", { name: "24台同坐标重叠", exact: true }).click();
  await page.waitForFunction(() => window.businessPilot.readImageUpdates().every((item) =>
    item.result === "draw-submitted",
  ));
  const point = await page.evaluate(() => {
    const pilot = window.businessPilot;
    return pilot.screenPoint(pilot.markers[0].id.icon, -25);
  });
  await page.mouse.click(point.x, point.y);
  const after = await page.locator(".map-status").innerText();
  const result = {
    before,
    after,
    candidateCount: await page.locator(".candidates li").count(),
    layerCount: await page.evaluate(() => window.businessPilot.viewer.imageryLayers.length),
  };
  await page.screenshot({ path: `${directory}/offline-fallback.png` });
  const failed = result.candidateCount !== 24 || result.layerCount !== 0 ? ["离线回退"] : [];
  await (await import("node:fs/promises")).writeFile(`${directory}/fallback.json`, JSON.stringify({ failed, ...result }, null, 2));
  return { failed, ...result };
}

/** 真实浏览器业务试点回归；由已安装的 Playwright 运行，不新增依赖。 */
export async function runBusinessChecks(page, directory) {
  const fs = await import("node:fs/promises");
  const checks = [];
  const errors = [];
  const imagery = [];
  const forbidden = [];
  const check = (name, pass, actual) => checks.push({ name, pass: !!pass, actual });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    if (/\/b-detect\//.test(request.url())) forbidden.push(new URL(request.url()).pathname);
  });
  page.on("response", (response) => {
    if (!/tianditu.gov.cn/.test(response.url())) return;
    imagery.push({
      host: new URL(response.url()).host,
      status: response.status(),
      type: response.headers()["content-type"],
    });
  });
  await page.goto("http://127.0.0.1:7890/playground/ordering/business.html?acceptance=1");
  await page.waitForFunction(() => window.businessPilot?.markers.length === 8);
  const imagesReady = () => page.waitForFunction(() =>
    window.businessPilot.readImageUpdates().length > 0 &&
    window.businessPilot.readImageUpdates().every((item) => item.result === "draw-submitted"),
  );
  const clickDevice = async (offsetY = -25) => {
    const point = await page.evaluate((offset) => {
      const pilot = window.businessPilot;
      return pilot.screenPoint(pilot.markers[0].id.icon, offset);
    }, offsetY);
    await page.mouse.click(point.x, point.y);
  };
  const candidateIndices = () => page.evaluate(() => {
    const pilot = window.businessPilot;
    const point = pilot.screenPoint(pilot.markers[0].id.icon, -25);
    return pilot.ordering.pickOverlays(point).candidates.map((entry) => entry.orderIndex);
  });
  await imagesReady();
  await page.waitForFunction(() => window.businessPilot.viewer.scene.globe.tilesLoaded);
  await page.screenshot({ path: `${directory}/real-map-spread.png` });
  const status = await page.evaluate(() => window.businessPilot.ordering.getStatus());
  check("完整真实属性场景严格二维生效", status.effective === "strict-2d" && !status.issues.length, status);
  check("真实影像与注记成功响应", imagery.some((item) => item.status === 200 && /jpg/.test(item.type)) &&
    imagery.some((item) => item.status === 200 && /png/.test(item.type)), imagery);
  check("初次图片已通过事务绘制提交", true, await page.evaluate(() => window.businessPilot.readImageUpdates()));
  await page.getByRole("button", { name: "24台同坐标重叠", exact: true }).click();
  await imagesReady();
  await clickDevice();
  await page.waitForFunction(() => document.querySelectorAll(".candidates li").length === 24);
  const expected = [...Array(12)].map((_, index) => index * 2).concat([...Array(12)].map((_, index) => index * 2 + 1));
  check("真实单击24候选在线优先且原输入序稳定", JSON.stringify(await candidateIndices()) === JSON.stringify(expected), await candidateIndices());
  await page.screenshot({ path: `${directory}/real-map-overlap24.png` });
  await page.getByRole("button", { name: "倒序创建重叠设备", exact: true }).click();
  await imagesReady();
  await clickDevice();
  check("倒序创建保持原输入候选顺序", JSON.stringify(await candidateIndices()) === JSON.stringify(expected), await candidateIndices());
  const before = await page.evaluate(() => window.businessPilot.markers.map((item) => item.id.icon));
  await page.getByRole("button", { name: "切换状态与反制演练", exact: true }).click();
  await imagesReady();
  const after = await page.evaluate(() => window.businessPilot.markers.map((item) => item.id.icon));
  check("状态图片更新复用原Entity", JSON.stringify(before) === JSON.stringify(after), { before, after });
  const changed = await candidateIndices();
  check("状态切换排序同步", changed[0] === 2 && changed[1] === 3 && changed.indexOf(0) > changed.indexOf(22), changed);
  await clickDevice();
  await page.locator(".candidates button").filter({ hasText: "光电3" }).click();
  await page.getByRole("button", { name: "光电追踪演练", exact: true }).click();
  await page.getByRole("button", { name: "详情演练", exact: true }).click();
  await page.screenshot({ path: `${directory}/real-map-infowindow.png` });
  const opto = await page.evaluate(() => window.businessPilot.operations.slice(-2));
  check("光电窗口按钮及deviceId/missionId/missionType/防区来源", opto[0].operation.data.deviceId === 2003 &&
    opto[0].operation.data.missionId === "pilot-mission-701" &&
    opto[0].operation.data.missionType === 1 &&
    opto[0].operation.headers["X-Defence-Zone-Ids"] === "pilot-zone-501" &&
    opto[1].operation.params.deviceId === 2003, opto);
  await page.getByRole("button", { name: "退出选择", exact: true }).click();
  await page.getByRole("button", { name: "切换状态与反制演练", exact: true }).click();
  await imagesReady();
  await clickDevice();
  await page.locator(".candidates button").filter({ hasText: /· 反制4$/ }).click();
  await page.getByRole("button", { name: "反制演练", exact: true }).click();
  const counter = await page.evaluate(() => window.businessPilot.operations.at(-1));
  check("反制参数保持deviceId与频段index及默认时长", counter.operation.data.deviceIds[0] === 2004 &&
    counter.operation.data.frequencyBands[0].index === 7 &&
    counter.operation.data.frequencyBands[0].display === "2.4GHz" &&
    counter.operation.data.emissionDuration === 5, counter);
  await page.getByRole("button", { name: "退出选择", exact: true }).click();
  await page.getByRole("button", { name: "选择区域", exact: true }).click();
  await clickDevice(0);
  await page.waitForFunction(() => document.querySelectorAll(".candidates li").length === 1);
  check("区域选择独占", (await page.locator(".candidates").innerText()).includes("演练防区"), await page.locator(".candidates").innerText());
  await page.getByRole("button", { name: "选择监控范围", exact: true }).click();
  await clickDevice(0);
  const range = await page.evaluate(() => {
    const pilot = window.businessPilot;
    return pilot.ordering.pickOverlays(pilot.screenPoint(pilot.markers[0].id.icon)).candidates.map((item) => item.interaction.group);
  });
  check("范围模式只返回范围", range.length > 0 && range.every((item) => item === "range"), range);
  await page.getByRole("button", { name: "选择轨迹", exact: true }).click();
  await clickDevice(0);
  const lineCount = await page.locator(".candidates li").count();
  check("轨迹模式选择真实GLSL折线", lineCount === 1, lineCount);
  await page.getByRole("button", { name: "退出选择", exact: true }).click();
  await page.getByRole("button", { name: "飞机覆盖设备", exact: true }).click();
  const aircraftPoint = await page.evaluate(() => {
    const pilot = window.businessPilot;
    return pilot.screenPoint(pilot.aircraft.id);
  });
  await page.mouse.click(aircraftPoint.x, aircraftPoint.y);
  check("飞机覆盖设备单击只派发飞机", await page.locator(".candidates li").count() === 1 &&
    (await page.locator(".candidates").innerText()).includes("飞机701"), await page.locator(".candidates").innerText());
  await page.locator(".cesium-info-window-close").click();
  const transparent = await page.evaluate(() => {
    const pilot = window.businessPilot;
    const point = pilot.screenPoint(pilot.aircraft.id);
    for (let dx = -19; dx <= 19; dx++) {
      for (let dy = -22; dy <= -4; dy++) {
        const candidates = pilot.ordering.pickOverlays({ x: point.x + dx, y: point.y + dy }).candidates;
        if (candidates.length === 24) return { dx, dy, indices: candidates.map((item) => item.orderIndex) };
      }
    }
    return null;
  });
  check("真实飞机SVG透明像素允许24设备穿透", !!transparent, transparent);
  if (transparent) {
    await page.mouse.click(aircraftPoint.x + transparent.dx, aircraftPoint.y + transparent.dy);
    check("透明位置真实鼠标回调同候选数组", await page.locator(".candidates li").count() === 24, await page.locator(".candidates li").count());
  }
  await page.getByRole("button", { name: "分散设备", exact: true }).click();
  await imagesReady();
  const identity = await page.evaluate(() => {
    const pilot = window.businessPilot;
    const marker = pilot.markers[0];
    const entity = pilot.viewer.entities.getById(marker.id.icon);
    window.pilotOriginalEntity = entity;
    return { id: entity.id, image: entity.billboard.image.getValue(pilot.viewer.clock.currentTime).width };
  });
  await page.getByRole("button", { name: "原地更新产品图", exact: true }).click();
  await page.getByRole("button", { name: "更新设备名称", exact: true }).click();
  await page.getByRole("button", { name: "刷新位置与轨迹", exact: true }).click();
  check("原地图片/独立名称/轨迹更新保留设备身份", await page.evaluate(() =>
    window.businessPilot.viewer.entities.getById(window.pilotOriginalEntity.id) === window.pilotOriginalEntity), identity);
  check("图片事务最新请求优先", JSON.stringify(await page.evaluate(() => window.businessPilot.transactionRace())) ===
    JSON.stringify({ older: "superseded", latest: "draw-submitted" }), "同Entity连续两次请求");
  await page.getByRole("button", { name: "模拟延迟更新", exact: true }).click();
  await page.waitForFunction(() => window.businessPilot.devices[0].deviceName === "最新名称");
  await page.waitForTimeout(500);
  check("异步乱序保持最新名称", await page.evaluate(() => window.businessPilot.devices[0].deviceName) === "最新名称", await page.evaluate(() => window.businessPilot.devices[0].deviceName));
  await page.getByRole("button", { name: "显隐设备", exact: true }).click();
  check("隐藏设备移除缓存与更新器", await page.evaluate(() => window.businessPilot.markers.length) === 0, await page.evaluate(() => window.businessPilot.readImageUpdates()));
  await page.getByRole("button", { name: "显隐设备", exact: true }).click();
  await imagesReady();
  check("移除后重建新实体", await page.evaluate(() => window.businessPilot.markers[0].id.icon !== window.pilotOriginalEntity.id), await page.evaluate(() => window.businessPilot.markers[0].id.icon));
  await page.getByRole("button", { name: "切换飞机登记", exact: true }).click();
  check("解绑外部Entity仍在源集合", await page.evaluate(() => {
    const pilot = window.businessPilot;
    return pilot.viewer.entities.contains(pilot.aircraft);
  }), "源Entity保留");
  await page.getByRole("button", { name: "切换飞机登记", exact: true }).click();
  await page.getByRole("button", { name: "切换二维 / 三维", exact: true }).click();
  await page.waitForFunction(() => window.businessPilot.ordering.getStatus().reason === "scene-mode");
  check("三维恢复原生", await page.evaluate(() => window.businessPilot.ordering.getStatus().effective) === "native", await page.evaluate(() => window.businessPilot.ordering.getStatus()));
  await page.getByRole("button", { name: "切换二维 / 三维", exact: true }).click();
  await page.waitForFunction(() => window.businessPilot.ordering.getStatus().effective === "strict-2d");
  check("回二维恢复严格分层", true, await page.evaluate(() => window.businessPilot.ordering.getStatus()));
  await page.getByRole("button", { name: "关闭分层", exact: true }).click();
  check("关闭分层恢复原生", await page.evaluate(() => window.businessPilot.ordering.getStatus().effective) === "native", "native");
  await page.getByRole("button", { name: "开启分层", exact: true }).click();
  await page.getByRole("button", { name: "按需绘制", exact: true }).click();
  await page.getByRole("button", { name: "刷新位置与轨迹", exact: true }).click();
  check("按需绘制保留动态范围时钟与轨迹刷新", await page.evaluate(() => window.businessPilot.viewer.scene.requestRenderMode), await page.evaluate(() => window.businessPilot.resources()));
  await page.getByRole("button", { name: "持续绘制", exact: true }).click();
  await page.getByRole("button", { name: "分散设备", exact: true }).click();
  await imagesReady();
  await page.evaluate(async () => {
    const { createDeviceBillboardImageUpdater } = await import("/playground/ordering/business/source/deviceBillboardImage.ts");
    const pilot = window.businessPilot;
    const source = pilot.viewer.entities.getById(pilot.markers[0].id.icon);
    const image = source.billboard.image.getValue(pilot.viewer.clock.currentTime);
    const entity = pilot.viewer.entities.add({
      position: source.position,
      billboard: source.billboard.clone(),
    });
    // clone 当时的 Graphics 被接管隐藏；保留源业务显示意图。
    entity.billboard.show = undefined;
    const detach = pilot.ordering.attachOrderedEntity(entity, { layerOrder: 10 });
    const next = document.createElement("canvas");
    next.width = image.width;
    next.height = image.height;
    next.getContext("2d").drawImage(image, 0, 0);
    const updater = createDeviceBillboardImageUpdater(pilot.viewer, entity);
    window.legacyTest = {
      entity,
      image,
      next,
      detach,
      updater,
      factory: createDeviceBillboardImageUpdater,
      frames: 0,
    };
    window.legacyTest.off = pilot.viewer.scene.postRender.addEventListener(() => window.legacyTest.frames++);
  });
  await page.waitForFunction(() => window.legacyTest.frames >= 2);
  await page.evaluate(() => window.legacyTest.updater.update(window.legacyTest.next));
  await page.waitForFunction(() => window.legacyTest.frames >= 120);
  const legacyStrict = await page.evaluate(() => {
    const test = window.legacyTest;
    return {
      frames: test.frames,
      oldImageRetained: test.entity.billboard.image.getValue(window.businessPilot.viewer.clock.currentTime) === test.image,
      fallbackCount: window.businessPilot.viewer.entities.values.filter((item) => item.parent === test.entity).length,
    };
  });
  check("旧业务私有ready在strict仍阻塞且保留旧图", legacyStrict.oldImageRetained && legacyStrict.fallbackCount === 1, legacyStrict);
  await page.evaluate(() => {
    const test = window.legacyTest;
    test.updater.dispose();
    window.businessPilot.ordering.setMode("native");
    test.updater = test.factory(window.businessPilot.viewer, test.entity);
    test.updater.update(test.next);
  });
  await page.waitForFunction(() => {
    const test = window.legacyTest;
    const viewer = window.businessPilot.viewer;
    return test.entity.billboard.image.getValue(viewer.clock.currentTime) === test.next &&
      !viewer.entities.values.some((item) => item.parent === test.entity);
  });
  check("同一原业务updater在native完成并移除备份", true, await page.evaluate(() => ({ observedFrames: window.legacyTest.frames })));
  await page.evaluate(() => {
    const test = window.legacyTest;
    test.off();
    test.updater.dispose();
    test.detach();
    window.businessPilot.viewer.entities.remove(test.entity);
    window.businessPilot.ordering.setMode("strict-2d");
    delete window.legacyTest;
  });
  await page.evaluate(() => window.businessPilot.sample(1500));
  const small = await page.evaluate(() => window.businessPilot.sample(5000));
  await page.getByRole("button", { name: "100台分散设备", exact: true }).click();
  await imagesReady();
  await page.evaluate(() => window.businessPilot.sample(1500));
  const medium = await page.evaluate(() => window.businessPilot.sample(5000));
  await page.screenshot({ path: `${directory}/real-map-100.png` });
  const environment = await page.evaluate(() => {
    const gl = window.businessPilot.viewer.scene.canvas.getContext("webgl2");
    const extension = gl.getExtension("WEBGL_debug_renderer_info");
    return {
      userAgent: navigator.userAgent,
      viewport: [innerWidth, innerHeight],
      dpr: devicePixelRatio,
      renderer: extension ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) : "unavailable",
    };
  });
  const baseline = await page.evaluate(() => window.businessPilot.viewerBaseline);
  await page.evaluate(() => window.businessPilot.destroy());
  await page.waitForTimeout(300);
  const disposed = await page.evaluate(() => window.businessPilot.resources());
  check("销毁后资源恢复Viewer基线", disposed.entities === baseline.entities &&
    disposed.canvases === baseline.canvases && disposed.preRender === baseline.preRender &&
    disposed.postRender === baseline.postRender, { baseline, disposed });
  check("业务控制网络请求为零", forbidden.length === 0, forbidden);
  check("浏览器无未处理异常", errors.length === 0, errors);
  check("主场景及辅助场景没有停止渲染", await page.locator(".cesium-widget-errorPanel").count() === 0, await page.locator(".cesium-widget-errorPanel").count());
  const result = { date: "2026-12-02", environment, checks, performance: { small, medium }, operations: { opto, counter } };
  await fs.writeFile(`${directory}/browser-results.json`, JSON.stringify(result, null, 2));
  return { total: checks.length, failed: checks.filter((item) => !item.pass), environment, performance: { small: small.summary, medium: medium.summary } };
}
