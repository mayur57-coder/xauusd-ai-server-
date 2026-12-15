
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

const PORT = process.env.PORT || 10000;
const BASE = "https://biquote.io/api";

async function getJSON(url) {
  const r = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(15000)
  });
  if (!r.ok) throw new Error("Market data API error: " + r.status);
  return r.json();
}

function send(res, status, body, type = "application/json; charset=utf-8") {
  res.writeHead(status, {
    "Content-Type": type,
    "Cache-Control": "no-store"
  });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
}

function createMcpServer() {
  const mcp = new McpServer({
    name: "xauusd-market-data",
    version: "1.0.0"
  });

  mcp.registerTool(
    "get_xauusd_live_price",
    { description: "Latest XAUUSD live price, bid, ask and spread." },
    async () => {
      const d = await getJSON(`${BASE}/XAUUSD`);
      return {
        content: [{ type: "text", text: JSON.stringify(d, null, 2) }]
      };
    }
  );

  for (const tf of ["1m", "5m", "15m", "1h"]) {
    mcp.registerTool(
      `get_xauusd_${tf}_candles`,
      { description: `Latest XAUUSD OHLC candles for ${tf}.` },
      async () => {
        const d = await getJSON(
          `${BASE}/XAUUSD/ohlc?interval=${tf}&limit=100`
        );
        return {
          content: [{ type: "text", text: JSON.stringify(d, null, 2) }]
        };
      }
    );
  }

  return mcp;
}

const server = createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, Mcp-Session-Id, Last-Event-Id"
  );

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    return res.end();
  }

  const u = new URL(req.url, `http://${req.headers.host}`);

  try {
    if (req.method === "GET" && u.pathname === "/health") {
      return send(res, 200, {
        status: "ok",
        service: "XAUUSD MCP + Dashboard"
      });
    }

    if (req.method === "GET" && u.pathname === "/") {
      const html = await readFile(
        join(process.cwd(), "index.html"),
        "utf8"
      );
      return send(res, 200, html, "text/html; charset=utf-8");
    }

    if (req.method === "GET" && u.pathname === "/api/price") {
      return send(res, 200, await getJSON(`${BASE}/XAUUSD`));
    }

    if (req.method === "GET" && u.pathname === "/api/candles") {
      const tf = u.searchParams.get("interval") || "5m";

      if (!["1m", "5m", "15m", "1h"].includes(tf)) {
        return send(res, 400, { error: "Unsupported interval" });
      }

      const data = await getJSON(
        `${BASE}/XAUUSD/ohlc?interval=${tf}&limit=150`
      );

      return send(res, 200, data);
    }

    if (req.method === "POST" && u.pathname === "/mcp") {
      const mcp = createMcpServer();
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined
      });

      await mcp.connect(transport);
      return await transport.handleRequest(req, res);
    }

    if (u.pathname === "/mcp") {
      return send(res, 405, {
        error: "MCP endpoint requires POST"
      });
    }

    return send(res, 404, { error: "Not found" });

  } catch (e) {
    console.error(e);
    return send(res, 502, {
      error: e.message || "Upstream request failed"
    });
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`XAUUSD dashboard listening on ${PORT}`);
});
