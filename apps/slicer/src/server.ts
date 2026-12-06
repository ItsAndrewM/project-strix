import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import { text } from "node:stream/consumers"
import { abortOnDisconnect } from "./disconnect.ts"
import { reasonOf, runData, runProbe, runSlice } from "./jobs.ts"
import {
  type DataProgress,
  decodeDataRequest,
  decodeProbeRequest,
  decodeSliceRequest,
  type JsonValue,
  type ProbeResult,
  type SliceProgress,
} from "./protocol.ts"

const PORT = 8080

const sendJson = (res: ServerResponse, status: number, body: ProbeResult | { error: string }): void => {
  res.writeHead(status, { "content-type": "application/json" })
  res.end(JSON.stringify(body))
}

const readJson = async (req: IncomingMessage): Promise<JsonValue> => {
  try {
    const body: JsonValue = JSON.parse(await text(req))
    return body
  } catch {
    return null
  }
}

const probe = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
  const request = decodeProbeRequest(await readJson(req))
  if (request === null) return sendJson(res, 400, { error: "expected { sources, frameAtMs }" })
  try {
    sendJson(res, 200, await runProbe(request))
  } catch (cause) {
    sendJson(res, 500, { error: reasonOf(cause) })
  }
}

const streamProgress = async <Progress extends SliceProgress | DataProgress>(
  res: ServerResponse,
  job: (emit: (progress: Progress) => void) => Promise<void>,
): Promise<void> => {
  const emit = (progress: Progress): void => {
    if (!res.headersSent) res.writeHead(200, { "content-type": "application/x-ndjson" })
    res.write(`${JSON.stringify(progress)}\n`)
  }
  try {
    await job(emit)
    res.end()
  } catch (cause) {
    if (res.headersSent) res.end()
    else sendJson(res, 500, { error: reasonOf(cause) })
  }
}

const slice = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
  const stop = abortOnDisconnect(res)
  const request = decodeSliceRequest(await readJson(req))
  if (request === null) return sendJson(res, 400, { error: "expected { sources, crop, windows }" })
  await streamProgress<SliceProgress>(res, (emit) => runSlice(request, emit, stop))
}

const data = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
  const stop = abortOnDisconnect(res)
  const request = decodeDataRequest(await readJson(req))
  if (request === null) return sendJson(res, 400, { error: "expected { source }" })
  await streamProgress<DataProgress>(res, (emit) => runData(request, emit, stop))
}

const health = async (_: IncomingMessage, res: ServerResponse): Promise<void> => {
  res.writeHead(200, { "content-type": "text/plain" })
  res.end("ok")
}

const ROUTES = new Map([
  ["GET /health", health],
  ["POST /probe", probe],
  ["POST /slice", slice],
  ["POST /data", data],
])

const server = createServer((req, res) => {
  const route = `${req.method} ${URL.parse(req.url ?? "/", "http://slicer")?.pathname}`
  const handler = ROUTES.get(route)
  if (handler === undefined) return sendJson(res, 404, { error: `no route for ${req.method} ${req.url}` })
  handler(req, res).catch((cause) => {
    if (res.headersSent) res.end()
    else sendJson(res, 500, { error: reasonOf(cause) })
  })
})

server.listen(PORT)
process.on("SIGTERM", () => server.close(() => process.exit(0)))
