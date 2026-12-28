import { useSyncExternalStore } from 'react';
import { engine } from '../engine/GameEngine';

export type ModalId = 'new' | 'saves' | 'settings' | 'info' | 'help' | null;

export function useSnapshot() {
  return useSyncExternalStore(engine.subscribe, engine.getSnapshot);
}

export { engine };

if (import.meta.env.DEV && typeof window !== 'undefined') {
  (window as unknown as { __godbox?: typeof engine }).__godbox = engine;
}
