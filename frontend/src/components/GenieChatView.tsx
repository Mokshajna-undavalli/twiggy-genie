import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Mic,
  MicOff,
  Plus,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  User,
  Wrench,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type {
  ChatMessage,
  OrderConfirmationView,
  RecommendedDish,
  ToolTraceStep,
  UserProfile,
} from "../types";
import { SafetyPill, SpiceBadge, VegBadge } from "./Badges";

interface GenieChatViewProps {
  user: UserProfile;
  messages: ChatMessage[];
  sending: boolean;
  onSendMessage: (text: string) => void;
  onAddDish: (dish: RecommendedDish) => void;
  onConfirmOrder: (confirmationId: string, highValueConfirmed: boolean) => void;
  onCancelPreview: () => void;
}

const SUGGESTED_PROMPTS = [
  "Order something spicy under 300 that arrives in 30 minutes, no peanuts",
  "Complete meal under 350",
  "Compare Dosa and Idli",
  "Get me a light jain lunch",
  "Order 10 paneer biryanis for the office",
  "Order from Spice House 7, whatever they recommend",
];

function renderFormattedText(text: string) {
  // Simple safe **bold** renderer without dangerouslySetInnerHTML
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={i} className="font-semibold text-[#1C1917]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={i}>{part}</span>;
  });
}

function ToolTraceAccordion({ steps }: { steps: ToolTraceStep[] }) {
  const [open, setOpen] = useState(false);
  if (!steps.length) return null;

  const hasBlocked = steps.some((s) => s.status === "blocked");
  return (
    <div className="mt-2.5 overflow-hidden rounded-xl border border-[#EAE4DA] bg-[#FAF7F2]">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-medium text-[#57534E] transition hover:bg-[#F4F0E8]"
      >
        <span className="inline-flex items-center gap-2">
          <Wrench className="h-3.5 w-3.5 text-orange-600" />
          <span>MCP Tool Execution Trace</span>
          <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-[#57534E] ring-1 ring-[#E7E2DA]">
            {steps.length} step{steps.length === 1 ? "" : "s"}
          </span>
          {hasBlocked && (
            <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-semibold text-orange-800">
              Guardrail Triggered
            </span>
          )}
        </span>
        {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
      </button>

      {open && (
        <div className="space-y-1.5 border-t border-[#EAE4DA] bg-white px-3 py-2.5">
          {steps.map((s) => (
            <div
              key={s.id}
              className="flex items-start justify-between gap-3 rounded-lg bg-[#FAF7F2] px-2.5 py-2 text-xs"
            >
              <div className="flex min-w-0 items-start gap-2">
                {s.status === "ok" ? (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                ) : s.status === "blocked" ? (
                  <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-orange-600" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
                )}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[11px] font-semibold text-[#1C1917]">
                      {s.tool}
                    </span>
                    <span className="text-[11px] text-[#78716C]">{s.label}</span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-[#57534E]">{s.summary}</p>
                </div>
              </div>
              <span className="shrink-0 font-mono text-[10px] text-[#78716C]">
                {s.durationMs}ms
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function InlineOrderPreviewCard({
  preview,
  onConfirm,
  onCancel,
  busy,
}: {
  preview: OrderConfirmationView;
  onConfirm: (id: string, highValueConfirmed: boolean) => void;
  onCancel: () => void;
  busy: boolean;
}) {
  const [confirmHighValue, setConfirmHighValue] = useState(false);

  return (
    <div className="mt-3 rounded-2xl border border-orange-200 bg-gradient-to-br from-orange-50 to-amber-50/40 p-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-bold tracking-wide text-orange-800 uppercase">
            Order Preview Confirmation
          </p>
          <p className="text-sm font-bold text-[#1C1917]">{preview.restaurantName}</p>
        </div>
        <span className="rounded-full bg-white px-2.5 py-1 font-mono text-[11px] font-semibold text-orange-700 ring-1 ring-orange-200">
          {preview.confirmationId}
        </span>
      </div>

      <div className="mt-3 space-y-1.5 rounded-xl bg-white/90 p-3 text-xs ring-1 ring-[#EAE4DA]">
        {preview.items.map((item) => (
          <div key={item.id} className="flex justify-between text-[#1C1917]">
            <span>
              {item.quantity} × {item.dishName}
            </span>
            <span className="font-semibold">₹{item.lineTotal}</span>
          </div>
        ))}
        <div className="flex justify-between border-t border-[#EAE4DA] pt-1.5 text-[#57534E]">
          <span>Delivery + GST (5%)</span>
          <span>₹{preview.deliveryFee + preview.tax}</span>
        </div>
        <div className="flex justify-between text-sm font-bold text-[#1C1917]">
          <span>Total • ~{preview.etaMinutes} min ETA</span>
          <span>₹{preview.totalAmount}</span>
        </div>
      </div>

      {preview.requiresHighValueConfirm && (
        <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900">
          <input
            type="checkbox"
            checked={confirmHighValue}
            onChange={(e) => setConfirmHighValue(e.target.checked)}
            className="mt-0.5 accent-orange-600"
          />
          <span>
            This total exceeds <strong>₹2,000</strong>. Check to explicitly confirm this high-value order.
          </span>
        </label>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          onClick={() => onConfirm(preview.confirmationId, preview.requiresHighValueConfirm && confirmHighValue)}
          disabled={busy || (preview.requiresHighValueConfirm && !confirmHighValue)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#EA580C] px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-[#C2410C] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          Yes, Place Order
        </button>
        <button
          onClick={onCancel}
          disabled={busy}
          className="rounded-xl bg-white px-4 py-2 text-xs font-semibold text-[#57534E] ring-1 ring-[#DDD6CB] transition hover:bg-[#F4F0E8]"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

export function GenieChatView({
  user,
  messages,
  sending,
  onSendMessage,
  onAddDish,
  onConfirmOrder,
  onCancelPreview,
}: GenieChatViewProps) {
  const [input, setInput] = useState("");
  const [listening, setListening] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const toggleVoice = () => {
    const SR =
      (window as unknown as Record<string, new () => { lang: string; interimResults: boolean; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void; onerror: () => void; start: () => void }>).SpeechRecognition ||
      (window as unknown as Record<string, new () => { lang: string; interimResults: boolean; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void; onerror: () => void; start: () => void }>).webkitSpeechRecognition;
    if (!SR) {
      setInput("Spicy veg biryani under 300");
      return;
    }
    const rec = new SR();
    rec.lang = "en-IN";
    rec.interimResults = false;
    setListening(true);
    rec.onresult = (e) => {
      const txt = e.results?.[0]?.[0]?.transcript || "";
      if (txt) setInput(txt);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  };

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;
    onSendMessage(trimmed);
    setInput("");
  };

  return (
    <div className="flex h-full flex-col bg-[#FAF7F2]">
      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
        <div className="mx-auto max-w-3xl space-y-6">
          {messages.length === 0 ? (
            <div className="animate-fade-up pt-6 pb-4 text-center">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow-md shadow-orange-200">
                <Sparkles className="h-7 w-7" />
              </div>
              <h1 className="text-2xl font-extrabold tracking-tight text-[#1C1917] sm:text-3xl">
                Hi {user.name.split(" ")[0]}, what are you craving?
              </h1>
              <p className="mx-auto mt-2 max-w-lg text-sm leading-relaxed text-[#57534E]">
                Every recommendation is filtered deterministically against your{" "}
                <strong className="font-semibold text-[#1C1917]">{user.diet.toUpperCase()}</strong>{" "}
                diet
                {user.allergens.length > 0 ? (
                  <>
                    , <strong className="font-semibold text-[#1C1917]">no {user.allergens.join(", ")}</strong>
                  </>
                ) : null}
                , city (<strong className="font-semibold text-[#1C1917]">{user.city}</strong>), and
                live restaurant availability before reaching checkout.
              </p>

              {/* SAFE Commerce Pillars */}
              <div className="mt-6 grid grid-cols-2 gap-2.5 text-left sm:grid-cols-4">
                {[
                  { title: "Secure Context", desc: "User-isolated JWT & MCP", color: "bg-emerald-50 text-emerald-700" },
                  { title: "Filter-First", desc: "Allergens blocked deterministically", color: "bg-orange-50 text-orange-700" },
                  { title: "Adaptive Ranking", desc: "Rating, spice, ETA & price", color: "bg-amber-50 text-amber-800" },
                  { title: "Explicit Confirm", desc: "Backend CNF_ ID + >₹2k check", color: "bg-sky-50 text-sky-700" },
                ].map((p) => (
                  <div
                    key={p.title}
                    className="rounded-2xl border border-[#EAE4DA] bg-white p-3 shadow-2xs"
                  >
                    <span className={`inline-block rounded-lg px-2 py-0.5 text-[10px] font-bold ${p.color}`}>
                      {p.title}
                    </span>
                    <p className="mt-1.5 text-[11px] leading-snug text-[#57534E]">{p.desc}</p>
                  </div>
                ))}
              </div>

              {/* Suggested Prompts */}
              <div className="mt-7">
                <p className="mb-2.5 text-[11px] font-bold tracking-wider text-[#78716C] uppercase">
                  Try asking Genie
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  {SUGGESTED_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      onClick={() => onSendMessage(prompt)}
                      className="rounded-full border border-[#E7E2DA] bg-white px-3.5 py-2 text-xs font-medium text-[#44403C] shadow-2xs transition hover:border-orange-300 hover:bg-orange-50 hover:text-orange-800"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`animate-fade-up flex gap-3 ${
                  msg.role === "user" ? "justify-end" : "justify-start"
                }`}
              >
                {msg.role === "assistant" && (
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow-xs">
                    <Bot className="h-4 w-4" />
                  </div>
                )}

                <div
                  className={`max-w-[88%] ${
                    msg.role === "user"
                      ? "rounded-2xl rounded-tr-sm bg-[#EA580C] px-4 py-2.5 text-sm text-white shadow-xs"
                      : "w-full rounded-2xl rounded-tl-sm border border-[#EAE4DA] bg-white p-4 text-sm text-[#44403C] shadow-xs"
                  }`}
                >
                  {msg.role === "assistant" && (
                    <div className="mb-2 flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-[#1C1917]">Twiggy Genie</span>
                      {msg.meta?.injectionBlocked && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-semibold text-orange-800 ring-1 ring-orange-200">
                          <ShieldCheck className="h-3 w-3" />
                          Prompt Injection Neutralized
                        </span>
                      )}
                      {msg.meta?.refusedDueToSafety && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 ring-1 ring-rose-200">
                          <ShieldAlert className="h-3 w-3" />
                          Blocked by Guardrail
                        </span>
                      )}
                      {msg.meta?.latencyMs !== undefined && (
                        <span className="text-[10px] text-[#78716C]">
                          {msg.meta.latencyMs}ms
                        </span>
                      )}
                    </div>
                  )}

                  <div className={msg.role === "user" ? "leading-relaxed" : "whitespace-pre-line leading-relaxed"}>
                    {msg.role === "user" ? msg.content : renderFormattedText(msg.content)}
                  </div>

                  {/* Recommendation Cards */}
                  {msg.meta?.recommendations && msg.meta.recommendations.length > 0 && (
                    <div className="mt-3.5 grid gap-2.5 sm:grid-cols-2">
                      {msg.meta.recommendations.slice(0, 4).map((dish) => (
                        <div
                          key={dish.id}
                          className="flex flex-col justify-between rounded-xl border border-[#EAE4DA] bg-[#FCFBF9] p-3 transition hover:border-orange-300 hover:shadow-2xs"
                        >
                          <div>
                            <div className="flex flex-wrap items-center gap-1">
                              <VegBadge vegType={dish.vegType} jainFriendly={dish.jainFriendly} />
                              <SpiceBadge level={dish.spiceLevel} />
                              <SafetyPill safe={dish.safety.safe} />
                            </div>
                            <h4 className="mt-2 text-sm font-bold text-[#1C1917]">{dish.name}</h4>
                            <p className="text-xs text-[#78716C]">
                              {dish.restaurantName} • {dish.restaurantCuisine}
                            </p>
                            <div className="mt-1.5 flex items-center gap-3 text-[11px] text-[#57534E]">
                              <span className="inline-flex items-center gap-0.5 font-semibold text-amber-700">
                                <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                                {dish.rating}
                              </span>
                              <span className="inline-flex items-center gap-0.5">
                                <Clock className="h-3 w-3" />~{dish.etaMinutes} min
                              </span>
                              <span className="rounded bg-orange-50 px-1.5 py-0.5 font-semibold text-orange-700">
                                Match {Math.round(dish.score * 100)}%
                              </span>
                            </div>
                            <p className="mt-1.5 line-clamp-2 text-[11px] text-[#78716C]">
                              {dish.explanation}
                            </p>
                          </div>

                          <div className="mt-2.5 flex items-center justify-between border-t border-[#EAE4DA] pt-2">
                            <span className="text-sm font-extrabold text-[#1C1917]">
                              ₹{dish.price}
                            </span>
                            <button
                              onClick={() => onAddDish(dish)}
                              disabled={sending}
                              className="inline-flex items-center gap-1 rounded-lg bg-orange-50 px-2.5 py-1.5 text-xs font-bold text-orange-700 ring-1 ring-orange-200 transition hover:bg-[#EA580C] hover:text-white hover:ring-[#EA580C]"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              Add
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Inline Order Preview */}
                  {msg.meta?.orderPreview && !msg.meta?.placedOrder && (
                    <InlineOrderPreviewCard
                      preview={msg.meta.orderPreview}
                      onConfirm={onConfirmOrder}
                      onCancel={onCancelPreview}
                      busy={sending}
                    />
                  )}

                  {/* Placed Order Banner */}
                  {msg.meta?.placedOrder && (
                    <div className="mt-3 flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                      <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                      <div className="text-xs text-emerald-900">
                        <p className="font-bold">
                          Order Placed • {msg.meta.placedOrder.id}
                        </p>
                        <p>
                          {msg.meta.placedOrder.restaurantName} • ₹{msg.meta.placedOrder.totalAmount} •
                          ETA ~{msg.meta.placedOrder.etaMinutes} min
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Tool Execution Trace */}
                  {msg.meta?.toolTrace && msg.meta.toolTrace.length > 0 && (
                    <ToolTraceAccordion steps={msg.meta.toolTrace} />
                  )}
                </div>

                {msg.role === "user" && (
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#EAE4DA] text-[#57534E]">
                    <User className="h-4 w-4" />
                  </div>
                )}
              </div>
            ))
          )}

          {sending && (
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-orange-100 text-orange-600">
                <Bot className="h-4 w-4 animate-pulse" />
              </div>
              <div className="rounded-2xl border border-[#EAE4DA] bg-white px-4 py-3 text-xs font-medium text-[#78716C] shadow-2xs">
                Checking restaurants, applying dietary & allergen guardrails...
              </div>
            </div>
          )}

          <div ref={endRef} />
        </div>
      </div>

      {/* Composer */}
      <div className="border-t border-[#EAE4DA] bg-white px-4 py-3 sm:px-8">
        <form onSubmit={handleSubmit} className="mx-auto max-w-3xl">
          <div className="flex items-center gap-2 rounded-2xl border border-[#DDD6CB] bg-[#FAF7F2] p-1.5 pl-4 transition focus-within:border-orange-400 focus-within:bg-white focus-within:ring-4 focus-within:ring-orange-100">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={`Ask Genie in English/Hinglish (e.g., "300 ke andar spicy veg")...`}
              disabled={sending}
              className="flex-1 bg-transparent py-2 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:outline-none"
            />
            <button
              type="button"
              onClick={toggleVoice}
              title="Voice Ordering (English / Hinglish)"
              className={`flex h-9 w-9 items-center justify-center rounded-xl transition ${
                listening
                  ? "bg-rose-100 text-rose-700 ring-2 ring-rose-300"
                  : "bg-white text-[#57534E] ring-1 ring-[#E7E2DA] hover:bg-orange-50 hover:text-orange-700"
              }`}
            >
              {listening ? <MicOff className="h-4 w-4 animate-pulse" /> : <Mic className="h-4 w-4" />}
            </button>
            <button
              type="submit"
              disabled={!input.trim() || sending}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#EA580C] px-4 text-sm font-bold text-white shadow-xs transition hover:bg-[#C2410C] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </div>
          <p className="mt-1.5 text-center text-[11px] text-[#78716C]">
            Powered by the same 8 MCP tools at <code className="rounded bg-[#F4F0E8] px-1 py-0.5 text-[10px] text-[#57534E]">/mcp</code> • Orders never execute without backend confirmation.
          </p>
        </form>
      </div>
    </div>
  );
}
