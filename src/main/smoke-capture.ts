import type { Rectangle, WebContents } from 'electron'
import { setTimeout as delay } from 'node:timers/promises'

// The test window may not have submitted its first frame on a virtual display.
export async function captureTestWindow(web: WebContents, rect?: Rectangle) {
  for (let attempt = 0; ; attempt++) {
    try {
      const frame = await web.capturePage(rect)
      if (frame.isEmpty()) throw Error('测试窗口截图为空')
      return frame
    } catch (error) {
      if (!(error instanceof Error) || error.message !== 'UnknownVizError' ||
          web.isDestroyed() || attempt >= 5) throw error
      await delay(100 * (attempt + 1))
    }
  }
}
