<script setup lang="ts">
import {
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
} from "vue";
import { benchmarkCases, OrderingBenchmark } from "./benchmark";
import { installTextureBenchmark, type TextureBackend } from "./textureBenchmark";

const host = ref<HTMLDivElement>();
const running = ref(false);
const progress = ref("等待开始");
const revision = ref("resumed-current");
const matrix = ref("all");
const strategy = ref("current");
const warmupSeconds = ref(3);
const sampleSeconds = ref(8);
const output = shallowRef("");
let benchmark: OrderingBenchmark | undefined;
let cancelled = false;

async function run(): Promise<void> {
  if (!benchmark || running.value) return;
  if (!Number.isFinite(warmupSeconds.value) || !Number.isFinite(sampleSeconds.value)
    || warmupSeconds.value < 1 || sampleSeconds.value < 1 || sampleSeconds.value > 120) {
    progress.value = "请填写有效时长：预热至少1秒，采样1～120秒";
    return;
  }
  running.value = true;
  cancelled = false;
  const baselineResources = benchmark.resources();
  const results = [];
  const environment = benchmark.environment();
  const configurations = benchmarkCases().filter((config) =>
    matrix.value === "all" || (config.mode === "strict-2d" && config.distribution === "spread"
      && (config.activity === "refresh" || (matrix.value === "key" && config.activity === "static"))),
  );
  const runs = configurations.flatMap((config) =>
    (strategy.value === "paired" ? ["baseline", "current"] : [strategy.value]).map((textureBackend) =>
      ({ config, textureBackend: textureBackend as TextureBackend }),
    ),
  );
  let failure = "";
  try {
    for (const { config, textureBackend } of runs) {
      if (cancelled) break;
      // 每组独立Viewer，防止原生atlas累积错误污染后续后端比较。
      benchmark.destroy();
      benchmark = new OrderingBenchmark(host.value!);
      progress.value = `${results.length + 1}/${runs.length} ${textureBackend} ${config.mode} ${config.count} ${config.distribution} ${config.activity}`;
      const restore = installTextureBenchmark(textureBackend);
      try {
        const result = await benchmark.sample(config, warmupSeconds.value * 1000, sampleSeconds.value * 1000);
        benchmark.clear();
        const immediateCleanup = benchmark.resources();
        const cleanupSettled = await benchmark.settleCleanup();
        results.push({
          ...result,
          textureBackend,
          immediateCleanup,
          cleanupSettled,
          cleanup: benchmark.resources(),
        });
      } finally {
        restore();
      }
      output.value = JSON.stringify({ revision: revision.value, environment, baselineResources, results });
    }
  } catch (error) {
    failure = `测量失败：${String(error)}`;
    progress.value = failure;
  } finally {
    benchmark.clear();
    output.value = JSON.stringify({
      revision: revision.value,
      environment,
      baselineResources,
      results,
      failure,
      cleanup: benchmark.resources(),
    });
    running.value = false;
    if (!cancelled && !failure) progress.value = `已完成${results.length}组，可导出原始数据`;
  }
}

function cancel(): void {
  cancelled = true;
  benchmark?.cancel();
  progress.value = "已停止";
}

function download(): void {
  const url = URL.createObjectURL(new Blob([output.value], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `ordering-${revision.value}-${Date.now()}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}

onMounted(() => {
  if (host.value) benchmark = new OrderingBenchmark(host.value);
});
onBeforeUnmount(() => benchmark?.destroy());
</script>

<template>
  <main>
    <div ref="host" class="map-host"></div>
    <aside class="benchmark-controls">
      <h1>地图分层开发验收</h1>
      <p>原始帧间隔、CPU耗时及缓存回读。保持页面可见，测量期间不要切换验收页。</p>
      <label>代码标记 <input v-model="revision" :disabled="running" /></label>
      <label>测量范围
        <select v-model="matrix" :disabled="running">
          <option value="all">完整36组</option>
          <option value="refresh">分层全量刷新3组</option>
          <option value="key">分层静态与刷新6组</option>
        </select>
      </label>
      <label>图片路径
        <select v-model="strategy" :disabled="running">
          <option value="current">当前实现</option>
          <option value="baseline">优化前快照</option>
          <option value="paired">逐组优化前后对照</option>
        </select>
      </label>
      <label>预热秒数
        <input
          v-model.number="warmupSeconds"
          type="number"
          min="1"
          :disabled="running"
        />
      </label>
      <label>采样秒数
        <input
          v-model.number="sampleSeconds"
          type="number"
          min="1"
          max="120"
          :disabled="running"
        />
      </label>
      <div class="actions">
        <button :disabled="running" @click="run">运行性能矩阵</button>
        <button :disabled="!running" @click="cancel">停止测量</button>
        <button :disabled="!output || running" @click="download">导出原始数据</button>
      </div>
      <p aria-live="polite">{{ progress }}</p>
      <details>
        <summary>原始结果</summary>
        <textarea aria-label="性能原始数据" :value="output" readonly></textarea>
      </details>
    </aside>
  </main>
</template>

<style scoped>
:global(body) { margin: 0; background: #233950; }
.map-host { width: 100vw; height: 100vh; }
.benchmark-controls { position: absolute; top: 12px; left: 12px; z-index: 100; width: 330px; padding: 16px; color: #edf5ff; background: #112035ed; }
h1 { font-size: 20px; }
p { font-size: 13px; line-height: 1.6; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
button, input { padding: 8px; }
label { display: block; margin: 6px 0; }
input { max-width: 180px; }
textarea { width: 100%; height: 100px; }
</style>
