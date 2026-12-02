<script setup lang="ts">
import {
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
} from "vue";
import { OrderingBenchmark } from "./benchmark";
import { compatibilityChecks, type CompatibilityResult } from "./compatibility";
import { compatibilityPreview } from "./compatibilityPreview";

const host = ref<HTMLDivElement>();
const running = ref(false);
const message = ref("等待开始");
const results = shallowRef<CompatibilityResult[]>([]);
const output = ref("");
let benchmark: OrderingBenchmark | undefined;
let clearPreview: (() => void) | undefined;

async function preview(labels: boolean): Promise<void> {
  if (!benchmark || running.value) return;
  clearPreview?.();
  benchmark.clear();
  const scene = await compatibilityPreview(benchmark.viewer, labels);
  clearPreview = scene.clear;
  message.value = labels ? `保留独立名称与刻度，状态：${scene.status.effective}/${scene.status.reason}`
    : "24台同坐标设备、动态轨迹、范围与雷达共同显示";
}

async function run(): Promise<void> {
  if (!benchmark || running.value) return;
  running.value = true;
  clearPreview?.();
  clearPreview = undefined;
  results.value = [];
  const before = benchmark.resources();
  try {
    await compatibilityChecks(benchmark.viewer, (result) => {
      results.value = [...results.value, result];
      message.value = `${result.result}：${result.name}`;
    });
    message.value = "兼容检查完成";
  } catch (error) {
    message.value = `兼容检查中断：${String(error)}`;
  } finally {
    output.value = JSON.stringify({
      environment: benchmark.environment(),
      before,
      after: benchmark.resources(),
      results: results.value,
      message: message.value,
    });
    running.value = false;
  }
}

function download(): void {
  const url = URL.createObjectURL(new Blob([output.value], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `ordering-compatibility-${Date.now()}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}

onMounted(() => { if (host.value) benchmark = new OrderingBenchmark(host.value); });
onBeforeUnmount(() => {
  clearPreview?.();
  benchmark?.destroy();
});
</script>

<template>
  <main>
    <div ref="host" class="map-host"></div>
    <aside class="compatibility-controls">
      <h1>地图兼容开发验收</h1>
      <button :disabled="running" @click="run">运行兼容矩阵</button>
      <button :disabled="running || !output" @click="download">导出兼容记录</button>
      <button :disabled="running" @click="preview(false)">展示范围与雷达</button>
      <button :disabled="running" @click="preview(true)">展示独立名称与刻度</button>
      <p aria-live="polite">{{ message }}</p>
      <ol>
        <li v-for="result in results" :key="result.name">{{ result.result }}：{{ result.name }}</li>
      </ol>
      <details>
        <summary>完整证据</summary>
        <textarea aria-label="兼容原始数据" :value="output" readonly></textarea>
      </details>
    </aside>
  </main>
</template>

<style scoped>
:global(body) { margin: 0; background: #233950; }
.map-host { width: 100vw; height: 100vh; }
.compatibility-controls { position: absolute; top: 12px; left: 12px; z-index: 100; width: 390px; max-height: 88vh; overflow: auto; padding: 16px; color: #edf5ff; background: #112035ed; }
h1 { font-size: 20px; }
p, li { font-size: 13px; line-height: 1.6; }
button { padding: 8px; margin-right: 8px; }
textarea { width: 100%; height: 100px; }
</style>
