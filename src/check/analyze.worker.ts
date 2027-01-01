import { analyze } from './analyze.ts'

self.onmessage = ({ data }: MessageEvent<{ text: string; local: boolean }>) => {
  try {
    self.postMessage(analyze(data.text, data.local))
  } catch {
    self.postMessage(null)
  }
}
