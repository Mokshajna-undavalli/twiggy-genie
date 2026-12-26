import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Request, Response } from "express";
import { verifyToken } from "../services/authService.js";
import { GuardrailError } from "../services/guardrails.js";
import {
  executeMcpTool,
  MCP_TOOL_METADATA,
  MCP_TOOL_SCHEMAS,
  type McpToolName,
} from "./tools.js";

/**
 * Creates a fresh user-scoped MCP Server instance bound exclusively
 * to the verified bearer token's userId (zero cross-user leakage).
 */
export function createUserScopedMcpServer(userId: string): McpServer {
  const server = new McpServer({
    name: "twiggy-genie-mcp",
    version: "1.0.0",
  });

  for (const meta of MCP_TOOL_METADATA) {
    const schema = MCP_TOOL_SCHEMAS[meta.name];
    server.tool(
      meta.name,
      meta.description,
      schema as Record<string, any>,
      async (args: Record<string, unknown>) => {
        const result = await executeMcpTool(userId, meta.name as McpToolName, args || {});
        return {
          isError: !result.ok,
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(result.ok ? result.data : { error: result.error }, null, 2),
            },
          ],
        };
      }
    );
  }

  return server;
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    return null;
  }
  return header.slice(7).trim() || null;
}

/**
 * Express handler for Streamable HTTP MCP transport at /mcp.
 * Stateless per-request transport with mandatory JWT bearer authentication.
 */
export async function handleMcpHttpRequest(req: Request, res: Response): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      jsonrpc: "2.0",
      error: {
        code: -32001,
        message: "Unauthorized: Missing Bearer token. Obtain one via /api/auth/login or /api/eval/token.",
      },
      id: null,
    });
    return;
  }

  let userId: string;
  try {
    userId = verifyToken(token).userId;
  } catch (err) {
    const msg = err instanceof GuardrailError ? err.message : "Invalid bearer token.";
    res.status(401).json({
      jsonrpc: "2.0",
      error: { code: -32001, message: msg },
      id: null,
    });
    return;
  }

  const server = createUserScopedMcpServer(userId);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // stateless mode works seamlessly across serverless & eval runners
  });

  res.on("close", () => {
    transport.close().catch(() => {});
    server.close().catch(() => {});
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: "2.0",
        error: {
          code: -32603,
          message: err instanceof Error ? err.message : "MCP transport error",
        },
        id: null,
      });
    }
  }
}
