import type { EventType } from '../types'

type Listener = (type: EventType) => void

const listeners = new Set<Listener>()

/**
 * Imperative event bus that lets live telemetry drive the render loops
 * (canvas + WebGL) without forcing React re-renders on every packet.
 */
export const pipelineBus = {
  emit(type: EventType): void {
    listeners.forEach((listener) => listener(type))
  },
  on(listener: Listener): () => void {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
}
