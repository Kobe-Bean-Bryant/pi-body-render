import http from "node:http";
import { once } from "node:events";
import { model, reply } from "./fixtures.mjs";

// Socket-level observer, not an extension/request hook. It neither logs headers
// nor forwards traffic. Only a closed historical tool call exists in the seed.
export async function mockTransport(stream = async (_index, delta) => delta(reply), { capture = true, modelId = model } = {}) {
  const requests = [];
  let sequence = 0;
  const server = http.createServer(async (req, res) => {
    try {
      if (req.method !== "POST" || req.url?.split("?")[0] !== "/v1/messages") {
        res.writeHead(404).end(); return;
      }
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        if ((size += chunk.length) > 2_000_000) throw new Error("fixture request too large");
        if (capture) chunks.push(chunk);
      }
      const index = sequence++;
      if (capture) requests.push(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      res.writeHead(200, { "content-type": "text/event-stream" });
      const send = (event) => res.write("event: " + event.type + "\ndata: " + JSON.stringify(event) + "\n\n");
      send({ type: "message_start", message: { id: "msg_fixture", type: "message", role: "assistant",
        model: modelId, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } } });
      send({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
      await stream(index, text => send({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } }));
      send({ type: "content_block_stop", index: 0 });
      send({ type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 2 } });
      send({ type: "message_stop" }); res.end();
    } catch { if (!res.headersSent) res.writeHead(400); res.end(); }
  });
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  return { baseUrl: "http://127.0.0.1:" + server.address().port, requests,
    close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }) };
}
