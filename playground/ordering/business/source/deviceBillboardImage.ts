import * as Cesium from "cesium";

// Cesium 1.134 的实体没有公开纹理就绪事件。将版本相关的访问集中在这里；
// ready 同时覆盖图片解码与纹理上传，不能用 Image.onload 或固定帧数代替。
function isBillboardReady(entity: Cesium.Entity) {
  const owner = entity.entityCollection?.owner as any;
  const collection = owner?.clustering?._billboardCollection;
  if (!collection) return false;
  for (let index = 0; index < collection.length; index++) {
    const billboard = collection.get(index);
    if (billboard.id === entity) return billboard.ready;
  }
  return false;
}

/** 保留同位置的旧纹理，直到原实体的新纹理已完成一次绘制。 */
export function createDeviceBillboardImageUpdater(viewer: any, entity: Cesium.Entity) {
  let fallback: Cesium.Entity | undefined;
  let removeListener: (() => void) | undefined;
  let pendingImage: HTMLCanvasElement | undefined;
  let uploading = false;
  let disposed = false;

  const clearFallback = () => {
    removeListener?.();
    removeListener = undefined;
    if (fallback) viewer.entities.remove(fallback);
    fallback = undefined;
    pendingImage = undefined;
    uploading = false;
  };

  return {
    update(image: HTMLCanvasElement) {
      if (disposed || !entity.billboard) return;
      // 初次绘制没有可保留的纹理。
      if (!entity.billboard.image) {
        entity.billboard.image = new Cesium.ConstantProperty(image);
        viewer.scene.requestRender();
        return;
      }
      pendingImage = image;
      if (!fallback) {
        fallback = viewer.entities.add({
          position: new Cesium.CallbackPositionProperty(
            (time, result) => entity.position?.getValue(time, result),
            false,
          ),
          billboard: entity.billboard.clone(),
        });
        if (fallback) fallback.parent = entity;
        
        removeListener = viewer.scene.postRender.addEventListener(() => {
          if (disposed || !entity.billboard) {
            clearFallback();
            return;
          }
          // 备份纹理也需要上传；准备好之前不能改动原图。
          if (!isBillboardReady(fallback!)) {
            viewer.scene.requestRender();
            return;
          }
          if (pendingImage) {
            entity.billboard.image = new Cesium.ConstantProperty(pendingImage);
            pendingImage = undefined;
            uploading = true;
          } else if (uploading && isBillboardReady(entity)) {
            clearFallback();
          }
          viewer.scene.requestRender();
        });
      }
      viewer.scene.requestRender();
    },
    dispose() {
      disposed = true;
      clearFallback();
    },
  };
}
