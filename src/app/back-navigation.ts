import { useEffect, useRef } from 'react';

/** Popover menus close before any screen-level overlay. */
export const BACK_PRIORITY_DIALOG = 300;
export const BACK_PRIORITY_MENU = 200;
export const BACK_PRIORITY_SETTINGS = 100;
export const BACK_PRIORITY_WORKSPACE = 80;
export const BACK_PRIORITY_SIDEBAR = 60;

interface BackLayer {
  priority: number;
  handler: () => void;
}

const layers: BackLayer[] = [];

declare global {
  interface Window {
    __novelHandleBack?: () => void;
  }
}

interface AndroidBackHost {
  setBackIntercept?: (active: boolean) => void;
}

function nativeHost(): AndroidBackHost | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { __novelHost?: AndroidBackHost }).__novelHost;
}

function syncNativeIntercept(): void {
  const host = nativeHost();
  if (host !== undefined && typeof host.setBackIntercept === 'function') {
    host.setBackIntercept(layers.length > 0);
  }
}

/** Register a layer that should consume one Android back press. Returns an unregister cleanup. */
export function registerBackLayer(handler: () => void, priority: number): () => void {
  const layer: BackLayer = { priority, handler };
  layers.push(layer);
  syncNativeIntercept();
  return () => {
    const index = layers.indexOf(layer);
    if (index < 0) return;
    layers.splice(index, 1);
    syncNativeIntercept();
  };
}

/**
 * Close the topmost active layer (highest priority; later registration wins ties).
 * Removes it before invoking its handler so the native side immediately knows whether
 * a following back press still has another layer to close.
 */
export function consumeBackLayer(): boolean {
  if (layers.length === 0) {
    syncNativeIntercept();
    return false;
  }
  let topIndex = 0;
  for (let index = 1; index < layers.length; index += 1) {
    if (layers[index]!.priority >= layers[topIndex]!.priority) topIndex = index;
  }
  const [top] = layers.splice(topIndex, 1);
  syncNativeIntercept();
  top?.handler();
  return true;
}

/** Called once before React mounts; Android invokes window.__novelHandleBack on hardware/gesture back. */
export function installBackNavigation(): void {
  if (typeof window === 'undefined') return;
  window.__novelHandleBack = () => {
    consumeBackLayer();
  };
  syncNativeIntercept();
  window.addEventListener('pagehide', () => {
    layers.length = 0;
    syncNativeIntercept();
  });
}

/** React helper: active layer calls handler on back; latest handler is kept without re-registering. */
export function useBackLayer(active: boolean, handler: () => void, priority: number): void {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;
  useEffect(() => {
    if (!active) return undefined;
    return registerBackLayer(() => handlerRef.current(), priority);
  }, [active, priority]);
}
