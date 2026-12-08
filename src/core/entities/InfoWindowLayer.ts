interface WindowEntry {
  element: HTMLElement;
  layerOrder?: number;
}

interface WindowLayer {
  host: HTMLElement;
  entries: Set<WindowEntry>;
}

const layers = new WeakMap<HTMLElement, WindowLayer>();

function updateStacking({ entries }: WindowLayer): void {
  // Stable sort preserves the insertion (or last click) order within each layer.
  const sorted = [...entries].sort((first, second) => {
    if (first.layerOrder === second.layerOrder) return 0;
    if (first.layerOrder === undefined) return -1;
    if (second.layerOrder === undefined) return 1;
    return first.layerOrder - second.layerOrder;
  });
  sorted.forEach(({ element }, index) => { element.style.zIndex = String(index); });
}

/** One bounded DOM stacking context per window container. */
export function attachInfoWindow(container: HTMLElement, content: HTMLElement, layerOrder?: number) {
  const document = container.ownerDocument;
  let layer = layers.get(container);
  if (!layer) {
    const host = document.createElement('div');
    Object.assign(host.style, {
      position: 'absolute', inset: '0', pointerEvents: 'none', zIndex: '1000',
    });
    container.appendChild(host);
    layer = { host, entries: new Set() };
    layers.set(container, layer);
  }
  const windowLayer = layer;
  // Separate the rank from caller styles on the popup, including its z-index.
  const element = document.createElement('div');
  Object.assign(element.style, { position: 'absolute', inset: '0', pointerEvents: 'none' });
  const entry = { element, layerOrder };
  element.appendChild(content);
  windowLayer.entries.add(entry);
  updateStacking(windowLayer);
  windowLayer.host.appendChild(element);

  return {
    setLayerOrder(value: number | undefined) {
      if (entry.layerOrder === value) return;
      entry.layerOrder = value;
      updateStacking(windowLayer);
    },
    bringToFront() {
      windowLayer.entries.delete(entry);
      windowLayer.entries.add(entry);
      updateStacking(windowLayer);
    },
    remove() {
      windowLayer.entries.delete(entry);
      element.remove();
      if (windowLayer.entries.size === 0) {
        windowLayer.host.remove();
        layers.delete(container);
      } else {
        updateStacking(windowLayer);
      }
    },
  };
}
