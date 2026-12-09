
import { createServer } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

const PORT = process.env.PORT || 10000;
const BASE_URL = "https://biquote.io/api";

async function getJSON(url) {
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(15000)
  });

  if (!response.ok) {
    throw new Error(`Market data API error: ${response.status}`);
  }

  return response.json();
}

function createMcpServer() {
  const mcp = new McpServer({
    name: "xauusd-market-data",
    version: "1.0.0"
  });

  mcp.registerTool(
    "get_xauusd_live_price",
    {
      description: "Get the latest XAUUSD gold price, bid, ask, spread and timestamp."
    },
    async () => {
      const data = await getJSON(`${BASE_URL}/XAUUSD`);
      return {
        content: [{
          type: "text",
          text: JSON.stringify(data, null, 2)
        }]
      };
    }
  );

  for (const interval of ["1m", "5m", "15m", "1h"]) {
    mcp.registerTool(
      `get_xauusd_${interval}_candles`,
      {
        description: `Get the latest XAUUSD OHLC candles for ${interval}.`
      },
      async () => {
        const url = `${BASE_URL}/XAUUSD/ohlc?interval=${interval}&limit=100`;
        const data = await getJSON(url);

        return {
          content: [{
            type: "text",
            text: JSON.stringify(data, null, 2)
          }]
        };
      }
    );
  }

  return mcp;
}

const httpServer = createServer(async (req, res) => {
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

  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ status: "ok", service: "XAUUSD MCP" }));
  }

  if (req.url === "/mcp") {
    const mcp = createMcpServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined
    });

    try {
      await mcp.connect(transport);
      await transport.handleRequest(req, res);
    } catch (error) {
      console.error("MCP error:", error);
      if (!res.headersSent) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "MCP server error" }));
      }
    }
    return;
  }

  res.writeHead(404, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: "Not found" }));
});

httpServer.listen(PORT, "0.0.0.0", () => {
  console.log(`XAUUSD MCP server running on port ${PORT}`);
});
