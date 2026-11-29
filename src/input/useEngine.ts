import { useSyncExternalStore } from 'react'
import { engine, type EngineSnapshot } from './inputEngine.ts'

/** Low frequency engine state for React (hovered tile, face warning, emergency...). */
export function useEngineSnapshot(): EngineSnapshot {
  return useSyncExternalStore(engine.subscribe, engine.getSnapshot, engine.getSnapshot)
}
