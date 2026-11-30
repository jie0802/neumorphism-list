interface SyncTask {
  id: string
  title: string
  completed: boolean
  createdAt: number
}

interface SyncPayload {
  tasks: SyncTask[]
  updatedAt: number
}

const MAX_BODY_BYTES = 256 * 1024
const MAX_TASKS = 500
const MAX_TITLE_LENGTH = 500
const MIN_CODE_LENGTH = 4
const MAX_CODE_LENGTH = 64

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  })
}

async function hashSyncCode(rawCode: string): Promise<string> {
  const normalized = rawCode.trim()
  const encoded = new TextEncoder().encode(`list-sync-v1:${normalized}`)
  const digest = await crypto.subtle.digest('SHA-256', encoded)
  const bytes = new Uint8Array(digest)
  let hex = ''
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0')
  }
  return `list:${hex}`
}

function sanitizeTasks(input: unknown): SyncTask[] | null {
  if (!Array.isArray(input) || input.length > MAX_TASKS) return null

  const cleaned: SyncTask[] = []
  for (const item of input) {
    if (!item || typeof item !== 'object') return null
    const candidate = item as Record<string, unknown>
    if (
      typeof candidate.id !== 'string' ||
      candidate.id.length === 0 ||
      candidate.id.length > 80 ||
      typeof candidate.title !== 'string' ||
      typeof candidate.completed !== 'boolean'
    ) {
      return null
    }
    const title = candidate.title.trim().slice(0, MAX_TITLE_LENGTH)
    if (!title) continue

    const createdAt =
      typeof candidate.createdAt === 'number' && Number.isFinite(candidate.createdAt)
        ? candidate.createdAt
        : Date.now()

    cleaned.push({
      id: candidate.id,
      title,
      completed: candidate.completed,
      createdAt,
    })
  }
  return cleaned
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname === '/api/health') {
      return jsonResponse({ ok: true })
    }

    const match = url.pathname.match(/^\/api\/sync\/([^/]+)$/)
    if (!match) {
      return jsonResponse({ error: 'Not Found' }, 404)
    }

    let rawCode: string
    try {
      rawCode = decodeURIComponent(match[1]).trim()
    } catch {
      return jsonResponse({ error: 'Invalid sync code encoding' }, 400)
    }

    if (rawCode.length < MIN_CODE_LENGTH || rawCode.length > MAX_CODE_LENGTH) {
      return jsonResponse(
        { error: `Sync code must be ${MIN_CODE_LENGTH}-${MAX_CODE_LENGTH} characters` },
        400,
      )
    }

    const kvKey = await hashSyncCode(rawCode)

    try {
      if (request.method === 'GET') {
        const stored = await env.TODO_KV.get<SyncPayload>(kvKey, 'json')
        if (!stored) {
          return jsonResponse({ tasks: null, updatedAt: 0 })
        }
        return jsonResponse({
          tasks: Array.isArray(stored.tasks) ? stored.tasks : [],
          updatedAt: typeof stored.updatedAt === 'number' ? stored.updatedAt : 0,
        })
      }

      if (request.method === 'PUT') {
        const contentLength = Number(request.headers.get('content-length') || '0')
        if (contentLength > MAX_BODY_BYTES) {
          return jsonResponse({ error: 'Payload too large' }, 413)
        }

        const rawBody = await request.text()
        if (rawBody.length > MAX_BODY_BYTES) {
          return jsonResponse({ error: 'Payload too large' }, 413)
        }

        let parsed: Record<string, unknown>
        try {
          parsed = JSON.parse(rawBody) as Record<string, unknown>
        } catch {
          return jsonResponse({ error: 'Invalid JSON body' }, 400)
        }

        const tasks = sanitizeTasks(parsed.tasks)
        if (!tasks) {
          return jsonResponse({ error: 'Invalid tasks payload' }, 400)
        }

        const updatedAt = Date.now()
        const payload: SyncPayload = { tasks, updatedAt }
        await env.TODO_KV.put(kvKey, JSON.stringify(payload))

        console.log(
          JSON.stringify({
            message: 'sync updated',
            count: tasks.length,
            updatedAt,
          }),
        )

        return jsonResponse({ ok: true, updatedAt })
      }

      return jsonResponse({ error: 'Method Not Allowed' }, 405)
    } catch (error) {
      console.error(
        JSON.stringify({
          message: 'sync handler failed',
          method: request.method,
          error: error instanceof Error ? error.message : String(error),
        }),
      )
      return jsonResponse({ error: 'Internal Server Error' }, 500)
    }
  },
} satisfies ExportedHandler<Env>
