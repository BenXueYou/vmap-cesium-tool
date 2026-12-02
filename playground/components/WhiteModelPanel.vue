<template>
  <section class="white-model-panel">
    <div class="panel-heading">
      <h2>建筑白模</h2>
      <span>{{ loadedCount }} / {{ models.length }} 已加载</span>
    </div>
    <p class="panel-description">选择省市定位查看建筑，勾选可控制显示。</p>
    <p v-if="!ready" class="panel-description">正在准备地图…</p>
    <p v-else-if="catalogLoading" class="panel-description" role="status">正在读取建筑白模…</p>
    <p v-if="catalogError" class="error-message" role="alert">{{ catalogError }}</p>
    <ul class="model-list">
      <li
        v-for="model in models"
        :key="model.id"
        class="model-row"
        :class="{ focused: focusedModelId === model.id }"
      >
        <label class="model-label">
          <input
            type="checkbox"
            :checked="model.visible"
            :disabled="!ready"
            @change="setVisible(model, ($event.target as HTMLInputElement).checked)"
          />
          <span>
            <strong>{{ model.name }}</strong>
            <small>{{ model.buildings.toLocaleString("zh-CN") }} 栋</small>
          </span>
        </label>
        <span class="model-status" role="status">
          {{ model.status === "error" ? "加载失败" : model.status === "loading" || model.pending > 0 ? "加载中…" : model.visible ? "已加载" : "已隐藏" }}
        </span>
        <button :disabled="!ready" :aria-label="`定位${model.name}`" @click="locate(model)">定位</button>
        <p v-if="model.error" class="error-message row-error" role="alert">{{ model.error }}</p>
      </li>
    </ul>
    <button :disabled="!ready || catalogLoading" @click="reload">重新加载</button>
  </section>
</template>

<script setup lang="ts">
import { toRef } from "vue";
import type { Viewer } from "cesium";
import { usePlaygroundWhiteModels } from "../hooks/usePlaygroundWhiteModels";

const props = defineProps<{ viewer: Viewer | null }>();
const {
  models,
  ready,
  loadedCount,
  catalogLoading,
  catalogError,
  focusedModelId,
  setVisible,
  locate,
  reload,
} = usePlaygroundWhiteModels(toRef(props, "viewer"));
</script>

<style scoped>
.white-model-panel {
  margin-top: 14px;
  padding: 12px;
  border: 1px solid rgba(51, 65, 85, 0.72);
  border-radius: 10px;
  color: #e2e8f0;
  background: rgba(2, 6, 23, 0.34);
}

.panel-heading,
.model-row,
.model-label {
  display: flex;
  align-items: center;
  gap: 10px;
}

.panel-heading {
  justify-content: space-between;
}

h2 {
  margin: 0;
  font-size: 14px;
}

.panel-heading > span,
.panel-description,
.model-status,
small {
  color: #94a3b8;
  font-size: 12px;
}

.panel-description {
  margin: 10px 0;
  line-height: 1.6;
}

.model-list {
  display: grid;
  gap: 8px;
  margin: 12px 0;
  padding: 0;
  list-style: none;
}

.model-row {
  flex-wrap: wrap;
  padding: 10px;
  border: 1px solid #334155;
  border-radius: 8px;
}

.model-row.focused {
  border-color: #3b82f6;
  background: rgba(37, 99, 235, 0.12);
}

.model-label {
  flex: 1;
  cursor: pointer;
}

.model-label input {
  width: 16px;
  height: 16px;
  accent-color: #3b82f6;
}

.model-label span {
  display: grid;
  gap: 4px;
}

strong {
  font-size: 13px;
}

button {
  padding: 6px 10px;
  border: 1px solid rgba(96, 165, 250, 0.3);
  border-radius: 6px;
  color: #f8fafc;
  font: inherit;
  font-size: 12px;
  background: rgba(15, 23, 42, 0.74);
  cursor: pointer;
}

button:disabled {
  opacity: 0.5;
  cursor: default;
}

.error-message {
  color: #fca5a5;
  font-size: 12px;
  line-height: 1.5;
}

.row-error {
  width: 100%;
  margin: 0;
}
</style>
