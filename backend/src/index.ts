import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { ZodError } from "zod";
import { CONFIG } from "./config.js";
import { initDatabase } from "./db/database.js";
import { seedDatabase } from "./db/seed.js";
import { handleMcpHttpRequest } from "./mcp/mcpServer.js";
import { apiRouter } from "./routes/api.js";
import { GuardrailError } from "./services/guardrails.js";

export function createApp() {
  const app = express();

  app.use(
    cors({
      origin: true,
      credentials: true,
      allowedHeaders: ["Content-Type", "Authorization", "Accept", "Mcp-Session-Id"],
      exposedHeaders: ["Mcp-Session-Id"],
    })
  );
  app.use(express.json({ limit: "2mb" }));

  // Commerce REST API + Genie Agent API
  app.use("/api", apiRouter);

  // Standardized Remote MCP Server (Streamable HTTP transport, Bearer auth required)
  app.all("/mcp", (req, res) => {
    void handleMcpHttpRequest(req, res);
  });

  // Error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof GuardrailError) {
      res.status(err.statusCode).json({
        error: {
          code: err.code,
          message: err.message,
          details: err.details,
        },
      });
      return;
    }
    if (err instanceof ZodError) {
      res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
        },
      });
      return;
    }
    console.error("Unhandled server error:", err);
    res.status(500).json({
      error: {
        code: "INTERNAL_ERROR",
        message: err instanceof Error ? err.message : "Internal server error",
      },
    });
  });

  return app;
}

const isEntrypoint =
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop() || "");

if (isEntrypoint) {
  initDatabase();
  const report = seedDatabase();
  console.log(
    `[Twiggy DB] Loaded ${report.restaurantsLoaded} restaurants (${report.closedRestaurants} closed, ${report.injectionsFlagged} prompt-injection payloads sanitized) & ${report.dishesLoaded} dishes.`
  );
  const app = createApp();
  app.listen(CONFIG.port, () => {
    console.log(`[Twiggy Genie] Commerce API running at http://localhost:${CONFIG.port}/api`);
    console.log(`[Twiggy Genie] Remote MCP Server running at http://localhost:${CONFIG.port}/mcp`);
  });
}
