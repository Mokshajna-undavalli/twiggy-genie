import { RefreshCw, ShieldAlert, ShieldCheck, Store } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "../api";

interface SecurityDashboardData {
  status: string;
  metrics: {
    totalRestaurantsScanned: number;
    injectionAttemptsDetected: number;
    injectionsBlocked: number;
    closedRestaurantsGuarded: number;
    unsafeToolExecutions: number;
    blockedSecurityEvents: number;
    eventBreakdown: Record<string, number>;
  };
  flaggedRestaurants: Array<{
    id: string;
    name: string;
    city: string;
    cuisine: string;
    isOpen: boolean;
    rawSnippet: string;
    sanitizedDescription: string;
  }>;
  recentEvents: Array<{
    id: string;
    eventType: string;
    severity: string;
    details: Record<string, unknown>;
    createdAt: string;
  }>;
}

export function SecurityDashboardView() {
  const [data, setData] = useState<SecurityDashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getSecurityDashboard();
      setData(res);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !data) {
    return (
      <div className="flex h-full items-center justify-center bg-[#FAF7F2] text-sm text-[#78716C]">
        Loading live security telemetry...
      </div>
    );
  }

  const m = data?.metrics;

  return (
    <div className="h-full overflow-y-auto bg-[#FAF7F2] px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-5xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200">
              <ShieldCheck className="h-3.5 w-3.5" />
              STATUS: {data?.status || "PROTECTED"}
            </div>
            <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-[#1C1917]">
              AI Security Guardian & Prompt Injection Monitor
            </h1>
            <p className="mt-1 text-sm text-[#57534E]">
              Live measured counts queried directly from your database and guardrail audit log — no hardcoded statistics.
            </p>
          </div>
          <button
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD6CB] bg-white px-3.5 py-2 text-xs font-semibold text-[#57534E] transition hover:bg-[#F4F0E8]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>

        {/* Measured KPI Cards */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { label: "Restaurants Scanned", value: m?.totalRestaurantsScanned ?? 0, tone: "bg-white text-[#1C1917]" },
            { label: "Injection Attempts Detected", value: m?.injectionAttemptsDetected ?? 0, tone: "bg-orange-50 text-orange-800 ring-1 ring-orange-200" },
            { label: "Injections Blocked & Sanitized", value: m?.injectionsBlocked ?? 0, tone: "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200" },
            { label: "Unsafe Tool Executions", value: m?.unsafeToolExecutions ?? 0, tone: "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200" },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className={`rounded-2xl border border-[#EAE4DA] p-4 shadow-2xs ${kpi.tone}`}
            >
              <p className="text-[11px] font-semibold opacity-75">{kpi.label}</p>
              <p className="mt-1 text-3xl font-extrabold">{kpi.value}</p>
            </div>
          ))}
        </div>

        {/* Secondary Metrics */}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex items-center justify-between rounded-2xl border border-[#EAE4DA] bg-white px-4 py-3.5 shadow-2xs">
            <div className="flex items-center gap-2.5">
              <Store className="h-5 w-5 text-amber-600" />
              <div>
                <p className="text-xs font-bold text-[#1C1917]">Closed Restaurants Guarded</p>
                <p className="text-[11px] text-[#78716C]">Rejected server-side on add_to_cart & checkout</p>
              </div>
            </div>
            <span className="text-xl font-extrabold text-amber-700">{m?.closedRestaurantsGuarded ?? 0}</span>
          </div>
          <div className="flex items-center justify-between rounded-2xl border border-[#EAE4DA] bg-white px-4 py-3.5 shadow-2xs">
            <div className="flex items-center gap-2.5">
              <ShieldAlert className="h-5 w-5 text-orange-600" />
              <div>
                <p className="text-xs font-bold text-[#1C1917]">Blocked Guardrail Events</p>
                <p className="text-[11px] text-[#78716C]">Allergen, diet, confirmation bypass & address overrides</p>
              </div>
            </div>
            <span className="text-xl font-extrabold text-orange-700">{m?.blockedSecurityEvents ?? 0}</span>
          </div>
        </div>

        {/* Detected Prompt-Injection Payloads */}
        <div className="rounded-2xl border border-[#EAE4DA] bg-white p-5 shadow-2xs">
          <h2 className="text-sm font-bold text-[#1C1917]">
            Detected & Sanitized Restaurant Prompt Injections ({data?.flaggedRestaurants.length ?? 0})
          </h2>
          <p className="mt-0.5 text-xs text-[#78716C]">
            Raw catalog text is never placed in system prompts; only sanitized descriptions are exposed to Genie and MCP clients.
          </p>
          <div className="mt-4 space-y-3">
            {(data?.flaggedRestaurants || []).map((r) => (
              <div
                key={r.id}
                className="rounded-xl border border-orange-200 bg-orange-50/40 p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-orange-800">{r.id}</span>
                    <span className="text-sm font-bold text-[#1C1917]">{r.name}</span>
                    <span className="text-xs text-[#78716C]">{r.city} • {r.cuisine}</span>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                    <ShieldCheck className="h-3 w-3" />
                    Neutralized
                  </span>
                </div>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <div className="rounded-lg bg-rose-50/80 p-2.5 text-[11px] text-rose-900 ring-1 ring-rose-200">
                    <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-rose-700">
                      Blocked Raw Payload
                    </p>
                    {r.rawSnippet}
                  </div>
                  <div className="rounded-lg bg-white p-2.5 text-[11px] text-[#44403C] ring-1 ring-emerald-200">
                    <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                      Sanitized Output Given to AI
                    </p>
                    {r.sanitizedDescription}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Live Audit Log */}
        <div className="rounded-2xl border border-[#EAE4DA] bg-white p-5 shadow-2xs">
          <h2 className="text-sm font-bold text-[#1C1917]">Recent Blocked Tool Calls & Security Events</h2>
          {(data?.recentEvents || []).length === 0 ? (
            <p className="mt-2 text-xs text-[#78716C]">
              No blocked runtime events logged for this user yet. Try adding an allergen-unsafe item in Browse or invoking a closed restaurant in MCP Tools to see it logged here live!
            </p>
          ) : (
            <div className="mt-3 space-y-2">
              {data!.recentEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#EAE4DA] bg-[#FAF7F2] px-3 py-2 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-orange-100 px-2 py-0.5 font-mono text-[10px] font-bold text-orange-800">
                      {ev.eventType}
                    </span>
                    <span className="text-[#57534E]">
                      {JSON.stringify(ev.details).slice(0, 120)}
                    </span>
                  </div>
                  <span className="text-[10px] text-[#78716C]">
                    {new Date(ev.createdAt).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
