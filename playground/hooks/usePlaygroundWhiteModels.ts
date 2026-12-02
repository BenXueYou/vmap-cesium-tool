import {
  computed,
  ref,
  watch,
  type ShallowRef,
} from "vue";
import {
  BoundingSphere,
  Cartesian3,
  Cesium3DTileset,
  HeadingPitchRange,
  Math as CesiumMath,
  SceneMode,
  type Viewer,
} from "cesium";

interface WhiteModelCatalogItem {
  id: string;
  name: string;
  buildings: number;
  url: string;
  focus: [number, number];
}

export interface WhiteModelState extends WhiteModelCatalogItem {
  visible: boolean;
  status: "loading" | "ready" | "error";
  pending: number;
  error: string;
}

export function usePlaygroundWhiteModels(viewer: ShallowRef<Viewer | null>) {
  const models = ref<WhiteModelState[]>([]);
  const catalogLoading = ref(false);
  const catalogError = ref("");
  const focusedModelId = ref("beijing");
  const reloadKey = ref(0);
  const tilesets = new Map<string, Cesium3DTileset>();
  const ready = computed(() => !!viewer.value);
  const loadedCount = computed(() =>
    models.value.filter((model) =>
      model.status === "ready",
    ).length,
  );

  function setVisible(model: WhiteModelState, visible: boolean) {
    model.visible = visible;
    const tileset = tilesets.get(model.id);
    if (!tileset || tileset.isDestroyed()) return;
    tileset.show = visible;
    viewer.value?.scene.requestRender();
  }

  function locate(model: WhiteModelState, duration = 1.2) {
    const current = viewer.value;
    if (!current || current.isDestroyed()) return;
    focusedModelId.value = model.id;
    setVisible(model, true);
    if (current.scene.mode !== SceneMode.SCENE3D) current.scene.morphTo3D(0);
    const target = Cartesian3.fromDegrees(model.focus[0], model.focus[1], 0);
    current.camera.flyToBoundingSphere(new BoundingSphere(target, 1), {
      offset: new HeadingPitchRange(0, CesiumMath.toRadians(-40), 2500),
      duration,
    });
  }

  function reload() {
    reloadKey.value += 1;
  }

  watch([viewer, reloadKey], async ([current], _previous, onCleanup) => {
    if (!current || current.isDestroyed()) return;
    const abort = new AbortController();
    const disposers: Array<() => void> = [];
    let disposed = false;
    onCleanup(() => {
      disposed = true;
      abort.abort();
      disposers.forEach((dispose) =>
        dispose(),
      );
      tilesets.forEach((tileset) => {
        if (!tileset.isDestroyed() && !current.isDestroyed()) {
          current.scene.primitives.remove(tileset);
        }
      });
      tilesets.clear();
    });

    catalogLoading.value = true;
    catalogError.value = "";
    try {
      const response = await fetch("/local-white-models/catalog.json", { signal: abort.signal });
      if (!response.ok) throw new Error("无法读取建筑白模，请检查本机数据目录后重试。");
      const catalog: WhiteModelCatalogItem[] = await response.json();
      if (disposed) return;
      const visibility = new Map(models.value.map((model) =>
        [model.id, model.visible] as const,
      ));
      models.value = catalog.map((item) =>
        ({
          ...item,
          visible: visibility.get(item.id) ?? true,
          status: "loading",
          pending: 0,
          error: "",
        }),
      );
      catalogLoading.value = false;
      const focused = models.value.find((model) =>
        model.id === focusedModelId.value,
      );
      if (focused?.visible) locate(focused, 0);
      await Promise.all(models.value.map(async (model) => {
        try {
          const tileset = await Cesium3DTileset.fromUrl(model.url, {
            maximumScreenSpaceError: 24,
            cacheBytes: 64 * 1024 * 1024,
            maximumCacheOverflowBytes: 32 * 1024 * 1024,
          });
          if (disposed || current.isDestroyed()) {
            tileset.destroy();
            return;
          }

          tileset.show = model.visible;
          tilesets.set(model.id, tileset);
          disposers.push(tileset.loadProgress.addEventListener((requests, processing) => {
            model.pending = requests + processing;
          }));
          disposers.push(tileset.tileFailed.addEventListener((error) => {
            model.error = "部分建筑加载失败，请重新加载。";
            console.error(`${model.name}建筑白模加载失败`, error);
          }));
          current.scene.primitives.add(tileset);
          model.status = "ready";
          current.scene.requestRender();
        } catch (error) {
          if (disposed) return;
          model.status = "error";
          model.error = "建筑白模加载失败，请重试。";
          console.error(`${model.name}建筑白模加载失败`, error);
        }
      }));
    } catch (error) {
      if (disposed) return;
      catalogError.value = "无法读取建筑白模，请检查本机数据目录后重试。";
      console.error("读取建筑白模目录失败", error);
    } finally {
      if (!disposed) catalogLoading.value = false;
    }
  }, { immediate: true, flush: "sync" });

  return {
    models,
    ready,
    loadedCount,
    catalogLoading,
    catalogError,
    focusedModelId,
    setVisible,
    locate,
    reload,
  };
}
