import { EventEmitter } from "node:events";

// In-process event bus. Everything the UI needs to see live (job progress,
// product state changes) is published here and fanned out over SSE.
const bus = new EventEmitter();
bus.setMaxListeners(100);

export function publish(type, data) {
  bus.emit("event", { type, data, at: new Date().toISOString() });
}

export function subscribe(listener) {
  bus.on("event", listener);
  return () => bus.off("event", listener);
}

export function sseHandler(req, res) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no"
  });
  res.write("retry: 2000\n\n");

  const send = (event) => {
    res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  };
  const unsubscribe = subscribe(send);
  const heartbeat = setInterval(() => res.write(": ping\n\n"), 20_000);

  req.on("close", () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
}
