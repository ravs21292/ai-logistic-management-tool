import http from "node:http";

const port = Number(process.env.PORT ?? "8080");
const maxBody = 1_000_000;

http
  .createServer((req, res) => {
    if (req.method !== "POST") {
      res.writeHead(404);
      res.end();
      return;
    }
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size <= maxBody) {
        chunks.push(chunk);
      }
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      console.log("[alert-sink]", new Date().toISOString(), raw.slice(0, 8000));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: "ok" }));
    });
  })
  .listen(port, "0.0.0.0", () => {
    console.log(`Alert webhook sink listening on :${port}`);
  });
