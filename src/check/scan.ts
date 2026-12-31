import type { Analysis } from './analyze.ts'
import { CheckError } from './github.ts'

// Keep parsing and graph traversal off the main thread even on hostile or deeply nested YAML.
export function scan(text: string, local: boolean): Promise<Analysis> {
  const worker = new Worker(new URL('./analyze.worker.ts', import.meta.url), { type: 'module' })
  return new Promise<Analysis>((resolve, reject) => {
    const timer = setTimeout(() => finish(null), 5000)
    function finish(result: Analysis | null) {
      worker.terminate()
      clearTimeout(timer)
      if (result) resolve(result)
      else reject(new CheckError('No supported deployment found. Try one Compose file with default services or drop Kubernetes YAML. Use up to 80 components and 240 connections.'))
    }
    worker.onmessage = event => finish(event.data)
    worker.onerror = () => finish(null)
    worker.postMessage({ text, local })
  })
}
