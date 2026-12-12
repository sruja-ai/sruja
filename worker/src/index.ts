import { answer } from './service.ts'
import type { Env } from './service.ts'

// The one shape a Worker has. Everything it does is asked of `answer`, which is tried out without a Worker.
export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return answer(request, env)
  },
}
