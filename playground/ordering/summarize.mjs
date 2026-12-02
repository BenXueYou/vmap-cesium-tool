import { readFile, writeFile } from "node:fs/promises";

const [input, output] = process.argv.slice(2);
if (!input) throw new Error("用法：node playground/ordering/summarize.mjs 原始.json [汇总.md]");
let data;
try {
  data = JSON.parse((await readFile(input, "utf8")).replace(/^\uFEFF/, ""));
} catch {
  throw new Error(`原始数据无法解析：${input}；请重新导出完整JSON，不能使用截断文本。`);
}
const number = (value) => typeof value === "number" ? value.toFixed(2) : "—";
const lines = [
  `代码标记：${data.revision}`,
  "",
  `环境：${JSON.stringify(data.environment)}`,
  "",
  "| 后端/图片路径 | 数量/分布/活动 | rAF中位/p95/p99/max ms (n) | render CPU p95 ms | 图标CPU p95/max ms | 重建图片draw中位/p95/max ms (n) | pick中位/p95 ms | 回读/采样期回读 | 采样期context分配 | >50ms帧 | 采集状态 |",
  "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
];
for (const result of data.results) {
  const { config, summary } = result;
  const raf = summary.rafIntervalMs;
  const pick = summary.pickCpuMs;
  const invalid = result.cancelled || result.hidden || result.renderLoopRunning === false || result.errors?.length > 0;
  const quality = invalid ? "无效/失败" : raf.samples < 100 ? "帧样本少，尾分位不稳定" : "无采集错误";
  const refresh = summary.imageRefreshDrawCpuMs ?? {};
  const focus = result.unfocused === undefined ? "焦点未记录" : result.unfocused ? "曾失焦" : "全程采样聚焦";
  const cleanup = result.cleanupSettled === undefined ? "清理等待未记录" : result.cleanupSettled ? "清理稳定" : "清理未稳定";
  lines.push(`| ${config.mode}/${result.textureBackend ?? "未记录"} | ${config.count}/${config.distribution}/${config.activity} | ${number(raf.median)}/${number(raf.p95)}/${number(raf.p99)}/${number(raf.max)} (${raf.samples}) | ${number(summary.renderCpuMs.p95)} | ${number(summary.iconPlaneDrawCpuMs.p95)}/${number(summary.iconPlaneDrawCpuMs.max)} | ${number(refresh.median)}/${number(refresh.p95)}/${number(refresh.max)} (${refresh.samples ?? 0}) | ${number(pick.median)}/${number(pick.p95)} | ${summary.reads}/${summary.measuredReads} | ${JSON.stringify(summary.measuredContextAllocations ?? {})} | ${summary.framesOver50ms} | ${quality}；${focus}；${cleanup} |`);
}
lines.push("", `初始资源：${JSON.stringify(data.baselineResources)}`, "", `最终清理：${JSON.stringify(data.cleanup)}`, "",
  "rAF间隔包含应用/浏览器调度；render CPU从验收preRender监听到postRender，未包含此前数据源更新和prepare；图标CPU为每平面每次draw。均不表示GPU完成时间。",
  "重建图片draw仅统计draw期间发生getImageData回读的平面调用；空值表示未采集或无回读，不表示零成本。context为采样期观察到的不同上下文累计数，不是存活资源或显存。",
  "rAF只统计窗口内完整相邻回调间隔；跨采样终点的最后长帧可能未进入rAF数组，可结合draw峰值和实际运行时长判断。焦点以每帧采样及事件记录为据。无采集错误不等于性能达标；少于100个样本时p99尤其不稳定。",
  data.results.every((result) => result.unfocused === undefined)
    ? "历史数据未记录焦点，前台未获得可靠证明，部分样本受约1秒调度影响。容量结论与未完成项见PHASE3.md。"
    : "本文件已记录焦点/可见性；失焦组单独标记，不能与全程聚焦样本直接混算。容量结论与未完成项见PHASE3.md。");
const text = lines.join("\n") + "\n";
if (output) await writeFile(output, text);
else console.log(text);
