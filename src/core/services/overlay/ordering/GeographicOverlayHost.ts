interface GeographicHost {
  element: HTMLElement;
  users: number;
}

const hosts = new WeakMap<HTMLElement, GeographicHost>();

/** Isolate geographic CSS ranks so a legacy plane index cannot overtake a window. */
export function retainGeographicOverlayHost(container: HTMLElement) {
  let host = hosts.get(container);
  if (!host) {
    const element = document.createElement('div');
    Object.assign(element.style, { position: 'absolute', inset: '0', zIndex: '1', pointerEvents: 'none' });
    container.append(element);
    host = { element, users: 0 };
    hosts.set(container, host);
  }
  const retained = host;
  retained.users++;
  return {
    element: retained.element,
    release() {
      if (--retained.users > 0) return;
      retained.element.remove();
      hosts.delete(container);
    },
  };
}
