import { Check, Copy, Play, Plug, ShieldCheck, Terminal } from "lucide-react";
import { useState } from "react";
import { api, getStoredToken } from "../api";
import type { McpToolMeta } from "../types";

interface McpToolsViewProps {
  tools: McpToolMeta[];
  onCartChanged: () => void;
}

const DEFAULT_ARGS: Record<string, Record<string, unknown>> = {
  search_restaurants: { city: "Bengaluru", vegetarian: true, max_price: 300, limit: 5 },
  get_menu: { restaurant_id: "R001", only_safe: true },
  add_to_cart: { dish_id: "D0001", quantity: 1 },
  view_cart: {},
  preview_order: {},
  place_order: { confirmation_id: "CNF_REPLACE_ME", high_value_confirmed: false },
  track_order: {},
  cancel_order: { order_id: "ORD_REPLACE_ME" },
};

export function McpToolsView({ tools, onCartChanged }: McpToolsViewProps) {
  const [selectedTool, setSelectedTool] = useState(tools[0]?.name || "search_restaurants");
  const [argsText, setArgsText] = useState(JSON.stringify(DEFAULT_ARGS.search_restaurants, null, 2));
  const [output, setOutput] = useState<string>("");
  const [running, setRunning] = useState(false);
  const [copied, setCopied] = useState(false);

  const token = getStoredToken() || "";
  const mcpUrl = `${window.location.origin}/mcp`;

  const configSnippet = JSON.stringify(
    {
      mcpServers: {
        "twiggy-genie": {
          url: mcpUrl,
          transport: "streamable-http",
          headers: {
            Authorization: `Bearer ${token ? token.slice(0, 22) + "..." : "<TOKEN_FROM_POST_/api/eval/token>"}`,
          },
        },
      },
    },
    null,
    2
  );

  const handleSelectTool = (name: string) => {
    setSelectedTool(name);
    setArgsText(JSON.stringify(DEFAULT_ARGS[name] || {}, null, 2));
    setOutput("");
  };

  const handleRun = async () => {
    setRunning(true);
    try {
      const parsed = JSON.parse(argsText || "{}");
      const res = await api.invokeMcpTool(selectedTool, parsed);
      setOutput(JSON.stringify(res, null, 2));
      if (["add_to_cart", "place_order", "cancel_order", "preview_order"].includes(selectedTool)) {
        onCartChanged();
      }
    } catch (err) {
      setOutput(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }, null, 2));
    } finally {
      setRunning(false);
    }
  };

  const copyConfig = () => {
    void navigator.clipboard.writeText(configSnippet);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="h-full overflow-y-auto bg-[#FAF7F2] px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-5xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2.5 py-0.5 text-[11px] font-bold text-orange-700 ring-1 ring-orange-200">
                <Plug className="h-3 w-3" />
                Streamable HTTP MCP
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                <ShieldCheck className="h-3 w-3" />
                Bearer Auth Required
              </span>
            </div>
            <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-[#1C1917]">
              MCP Server & Tool Playground
            </h1>
            <p className="mt-1 text-sm text-[#57534E]">
              All 8 standardized tools exposed at{" "}
              <code className="rounded bg-white px-2 py-0.5 text-xs font-semibold text-orange-700 ring-1 ring-[#EAE4DA]">
                {mcpUrl}
              </code>{" "}
              power both Genie and external MCP clients (Claude, Cursor).
            </p>
          </div>
        </div>

        {/* 8 Tools Grid */}
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {tools.map((t) => {
            const active = selectedTool === t.name;
            return (
              <button
                key={t.name}
                onClick={() => handleSelectTool(t.name)}
                className={`rounded-2xl border p-3.5 text-left transition ${
                  active
                    ? "border-orange-400 bg-orange-50 shadow-xs ring-2 ring-orange-100"
                    : "border-[#EAE4DA] bg-white hover:border-orange-200"
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono text-xs font-bold text-[#1C1917]">{t.name}</span>
                  {t.requiresConfirmation && (
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                      CNF
                    </span>
                  )}
                </div>
                <p className="mt-1.5 line-clamp-2 text-[11px] leading-snug text-[#57534E]">
                  {t.description}
                </p>
              </button>
            );
          })}
        </div>

        {/* Live Playground (Light Theme!) */}
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-[#EAE4DA] bg-white p-4 shadow-2xs">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-[#1C1917]">
                <Terminal className="h-4 w-4 text-orange-600" />
                Invoke <span className="font-mono text-orange-700">{selectedTool}</span>
              </div>
              <button
                onClick={handleRun}
                disabled={running}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#EA580C] px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-[#C2410C] disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                {running ? "Running..." : "Run Tool"}
              </button>
            </div>
            <textarea
              value={argsText}
              onChange={(e) => setArgsText(e.target.value)}
              rows={9}
              className="w-full rounded-xl border border-[#E7E2DA] bg-[#FAF7F2] p-3 font-mono text-xs text-[#1C1917] focus:border-orange-400 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="rounded-2xl border border-[#EAE4DA] bg-white p-4 shadow-2xs">
            <p className="mb-2 text-sm font-bold text-[#1C1917]">Response Payload</p>
            <pre className="h-[214px] overflow-auto rounded-xl border border-[#E7E2DA] bg-[#FAF7F2] p-3 font-mono text-[11px] leading-relaxed text-[#44403C]">
              {output || "// Click 'Run Tool' to inspect the live response"}
            </pre>
          </div>
        </div>

        {/* Client Connection Config */}
        <div className="rounded-2xl border border-[#EAE4DA] bg-white p-4 shadow-2xs">
          <div className="mb-2 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-[#1C1917]">
                Connect Claude / Cursor / External MCP Client
              </h3>
              <p className="text-xs text-[#78716C]">
                Generate fresh isolated tokens anytime via{" "}
                <code className="rounded bg-[#F4F0E8] px-1 py-0.5 text-[11px]">POST /api/eval/token</code>
              </p>
            </div>
            <button
              onClick={copyConfig}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD6CB] bg-[#FAF7F2] px-3 py-1.5 text-xs font-semibold text-[#57534E] hover:bg-[#F4F0E8]"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copied" : "Copy JSON"}
            </button>
          </div>
          <pre className="overflow-x-auto rounded-xl border border-[#E7E2DA] bg-[#FAF7F2] p-3 font-mono text-[11px] text-[#44403C]">
            {configSnippet}
          </pre>
        </div>
      </div>
    </div>
  );
}
