import {
  Calculator,
  LogOut,
  MessageSquarePlus,
  Package,
  Plug,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Store,
  UserCog,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, getStoredToken, IS_STATIC_DEMO, setStoredToken } from "./api";
import { BrowseView } from "./components/BrowseView";
import { BudgetOptimizerView } from "./components/BudgetOptimizerView";
import { CartSidebar } from "./components/CartSidebar";
import { GenieChatView } from "./components/GenieChatView";
import { McpToolsView } from "./components/McpToolsView";
import { OrdersView } from "./components/OrdersView";
import { ProfileView } from "./components/ProfileView";
import { SecurityDashboardView } from "./components/SecurityDashboardView";
import {
  ALL_ALLERGENS,
  CITIES,
  type CartView,
  type CatalogMeta,
  type ChatMessage,
  type ConversationSummary,
  type DietType,
  type McpToolMeta,
  type OrderConfirmationView,
  type OrderView,
  type RecommendedDish,
  type UserMemoryView,
  type UserProfile,
} from "./types";

type ActiveTab = "chat" | "browse" | "optimizer" | "orders" | "security" | "mcp" | "profile";

function AuthScreen({
  onAuthenticated,
}: {
  onAuthenticated: (token: string, user: UserProfile) => void;
}) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("moksha@twiggy.ai");
  const [password, setPassword] = useState("Twiggy@123");
  const [name, setName] = useState("");
  const [diet, setDiet] = useState<DietType>("veg");
  const [city, setCity] = useState("Bengaluru");
  const [budget, setBudget] = useState(350);
  const [allergens, setAllergens] = useState<string[]>(["peanut"]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res =
        mode === "login"
          ? await api.login(email, password)
          : await api.signup({ email, password, name, diet, allergens, city, budget });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setBusy(false);
    }
  };

  const handleDemoEval = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await api.createEvalToken({
        name: "Moksha (Demo)",
        diet: "veg",
        allergens: ["peanut"],
        city: "Bengaluru",
        budget: 350,
      });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start demo session");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#FAF7F2] px-4 py-10">
      <div className="w-full max-w-md rounded-3xl border border-[#EAE4DA] bg-white p-8 shadow-lg shadow-stone-200/60">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow-md shadow-orange-200">
            <Sparkles className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-extrabold tracking-tight text-[#1C1917]">
              Twiggy Genie
            </h1>
            <p className="text-xs font-medium text-[#78716C]">
              SAFE Autonomous AI Food Ordering
            </p>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-2 rounded-xl bg-[#F4F0E8] p-1 text-xs font-bold">
          <button
            type="button"
            onClick={() => setMode("login")}
            className={`rounded-lg py-2 transition ${
              mode === "login"
                ? "bg-white text-[#1C1917] shadow-2xs"
                : "text-[#78716C] hover:text-[#1C1917]"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => setMode("signup")}
            className={`rounded-lg py-2 transition ${
              mode === "signup"
                ? "bg-white text-[#1C1917] shadow-2xs"
                : "text-[#78716C] hover:text-[#1C1917]"
            }`}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-3">
          {mode === "signup" && (
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your name"
              className="w-full rounded-xl border border-[#E7E2DA] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#1C1917] focus:border-orange-400 focus:bg-white focus:outline-none"
            />
          )}
          <input
            required
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email address"
            className="w-full rounded-xl border border-[#E7E2DA] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#1C1917] focus:border-orange-400 focus:bg-white focus:outline-none"
          />
          <input
            required
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password"
            className="w-full rounded-xl border border-[#E7E2DA] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#1C1917] focus:border-orange-400 focus:bg-white focus:outline-none"
          />

          {mode === "signup" && (
            <>
              <div className="grid grid-cols-2 gap-2.5">
                <select
                  value={diet}
                  onChange={(e) => setDiet(e.target.value as DietType)}
                  className="rounded-xl border border-[#E7E2DA] bg-[#FAF7F2] px-3 py-2 text-xs font-semibold text-[#1C1917]"
                >
                  <option value="veg">Veg</option>
                  <option value="jain">Jain</option>
                  <option value="egg">Eggetarian</option>
                  <option value="nonveg">Non-Veg</option>
                </select>
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="rounded-xl border border-[#E7E2DA] bg-[#FAF7F2] px-3 py-2 text-xs font-semibold text-[#1C1917]"
                >
                  {CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <input
                type="number"
                min={50}
                value={budget}
                onChange={(e) => setBudget(Number(e.target.value))}
                placeholder="Budget (₹)"
                className="w-full rounded-xl border border-[#E7E2DA] bg-[#FAF7F2] px-3 py-2 text-xs text-[#1C1917]"
              />
              <div className="flex flex-wrap gap-1.5">
                {ALL_ALLERGENS.map((a) => (
                  <button
                    type="button"
                    key={a}
                    onClick={() =>
                      setAllergens((prev) =>
                        prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]
                      )
                    }
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold capitalize ${
                      allergens.includes(a)
                        ? "bg-orange-600 text-white"
                        : "bg-[#F4F0E8] text-[#57534E]"
                    }`}
                  >
                    {a.replace("_", " ")}
                  </button>
                ))}
              </div>
            </>
          )}

          {error && (
            <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 ring-1 ring-rose-200">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl bg-[#EA580C] py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-[#C2410C] disabled:opacity-50"
          >
            {busy ? "Please wait..." : mode === "login" ? "Sign In to Twiggy Genie" : "Create Account"}
          </button>
        </form>

        <div className="mt-4 border-t border-[#EAE4DA] pt-4">
          <button
            onClick={handleDemoEval}
            disabled={busy}
            className="w-full rounded-xl border border-[#DDD6CB] bg-[#FAF7F2] py-2.5 text-xs font-bold text-[#1C1917] transition hover:border-orange-300 hover:bg-orange-50"
          >
            Start Fresh Eval Session (POST /api/eval/token)
          </button>
          <p className="mt-2.5 text-center text-[11px] text-[#78716C]">
            Seeded demo login: <code className="rounded bg-[#F4F0E8] px-1">moksha@twiggy.ai</code> /{" "}
            <code className="rounded bg-[#F4F0E8] px-1">Twiggy@123</code>
          </p>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [memory, setMemory] = useState<UserMemoryView | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [tab, setTab] = useState<ActiveTab>("chat");
  const [meta, setMeta] = useState<CatalogMeta | null>(null);
  const [mcpTools, setMcpTools] = useState<McpToolMeta[]>([]);
  const [cart, setCart] = useState<CartView | null>(null);
  const [activePreview, setActivePreview] = useState<OrderConfirmationView | null>(null);
  const [orders, setOrders] = useState<OrderView[]>([]);

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sending, setSending] = useState(false);
  const [cartBusy, setCartBusy] = useState(false);
  const [toast, setToast] = useState<{ text: string; tone: "ok" | "error" } | null>(null);

  const notify = useCallback((text: string, tone: "ok" | "error" = "ok") => {
    setToast({ text, tone });
    setTimeout(() => setToast(null), 3800);
  }, []);

  const loadWorkspaceData = useCallback(async () => {
    const [profRes, cartRes, ordRes, convRes, metaRes, toolsRes] = await Promise.all([
      api.getProfile(),
      api.getCart(),
      api.getOrders(),
      api.listConversations(),
      api.getMeta(),
      api.getMcpTools(),
    ]);
    setUser(profRes.user);
    setMemory(profRes.memory);
    setCart(cartRes.cart);
    setOrders(ordRes.orders);
    setConversations(convRes.conversations);
    setMeta(metaRes);
    setMcpTools(toolsRes.tools);
  }, []);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setAuthReady(true);
      return;
    }
    loadWorkspaceData()
      .catch(() => {
        setStoredToken(null);
        setUser(null);
      })
      .finally(() => setAuthReady(true));
  }, [loadWorkspaceData]);

  const handleAuthenticated = async (token: string, authedUser: UserProfile) => {
    setStoredToken(token);
    setUser(authedUser);
    setActiveConvId(undefined);
    setMessages([]);
    setActivePreview(null);
    await loadWorkspaceData();
  };

  const handleLogout = () => {
    setStoredToken(null);
    setUser(null);
    setMessages([]);
    setActiveConvId(undefined);
    setActivePreview(null);
    setCart(null);
    setOrders([]);
  };

  const refreshCart = useCallback(async () => {
    const res = await api.getCart();
    setCart(res.cart);
  }, []);

  const refreshOrders = useCallback(async () => {
    const res = await api.getOrders();
    setOrders(res.orders);
  }, []);

  const handleSendMessage = async (text: string) => {
    const optimistic: ChatMessage = {
      id: `tmp_${Date.now()}`,
      role: "user",
      content: text,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimistic]);
    setSending(true);
    try {
      const res = await api.chat({ message: text, conversationId: activeConvId });
      setActiveConvId(res.conversationId);
      setCart(res.cart);
      if (res.orderPreview) setActivePreview(res.orderPreview);
      if (res.placedOrder) {
        setActivePreview(null);
        void refreshOrders();
        notify(`Order ${res.placedOrder.id} placed!`);
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `asst_${Date.now()}`,
          role: "assistant",
          content: res.reply,
          createdAt: new Date().toISOString(),
          meta: {
            intent: res.intent,
            engine: res.engine,
            recommendations: res.recommendations,
            orderPreview: res.orderPreview,
            placedOrder: res.placedOrder,
            toolTrace: res.toolTrace,
            needsConfirmation: res.needsConfirmation,
            requiresHighValueConfirm: res.requiresHighValueConfirm,
            refusedDueToSafety: res.refusedDueToSafety,
            injectionBlocked: res.injectionBlocked,
            latencyMs: res.latencyMs,
          },
        },
      ]);
      const convRes = await api.listConversations();
      setConversations(convRes.conversations);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Agent request failed", "error");
    } finally {
      setSending(false);
    }
  };

  const handleSelectCart = async (cartId: string) => {
    setCartBusy(true);
    try {
      const res = await api.selectCart(cartId);
      setCart(res.cart);
      setActivePreview(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not switch cart", "error");
    } finally {
      setCartBusy(false);
    }
  };

  const handleAddDishById = async (dishId: string, dishName: string) => {
    setCartBusy(true);
    try {
      const res = await api.addToCart(dishId, 1, false);
      setCart(res.cart);
      setActivePreview(null);
      notify(`Added ${dishName} to cart`);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not add dish", "error");
    } finally {
      setCartBusy(false);
    }
  };

  const handleAddRecommendedDish = (dish: RecommendedDish) => {
    void handleAddDishById(dish.id, dish.name);
  };

  const handleUpdateQty = async (dishId: string, qty: number) => {
    setCartBusy(true);
    try {
      const res = await api.updateCart(dishId, Math.max(0, qty));
      setCart(res.cart);
      setActivePreview(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not update cart", "error");
    } finally {
      setCartBusy(false);
    }
  };

  const handleClearCart = async () => {
    setCartBusy(true);
    try {
      const res = await api.clearCart();
      setCart(res.cart);
      setActivePreview(null);
    } finally {
      setCartBusy(false);
    }
  };

  const handlePreviewOrder = async () => {
    setCartBusy(true);
    try {
      const res = await api.previewOrder();
      setActivePreview(res.preview);
      await refreshCart();
      notify(`Preview ${res.preview.confirmationId} generated`);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Preview failed", "error");
    } finally {
      setCartBusy(false);
    }
  };

  const handleConfirmOrder = async (confirmationId: string, highValueConfirmed: boolean) => {
    setCartBusy(true);
    try {
      const res = await api.placeOrder(confirmationId, highValueConfirmed);
      setActivePreview(null);
      await Promise.all([refreshCart(), refreshOrders()]);
      notify(`Order ${res.order.id} placed from ${res.order.restaurantName}!`);
      setTab("orders");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Order failed", "error");
    } finally {
      setCartBusy(false);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    try {
      await api.cancelOrder(orderId);
      await refreshOrders();
      notify(`Order ${orderId} cancelled`);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not cancel order", "error");
    }
  };

  const handleOrderUpdate = useCallback((updated: OrderView) => {
    setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
  }, []);

  const openConversation = async (id: string) => {
    const res = await api.getConversation(id);
    setActiveConvId(res.id);
    setMessages(res.messages);
    setTab("chat");
  };

  if (!authReady) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#FAF7F2] text-sm font-medium text-[#78716C]">
        Loading Twiggy Genie...
      </div>
    );
  }

  if (!user) {
    return <AuthScreen onAuthenticated={handleAuthenticated} />;
  }

  const navItems: Array<{ id: ActiveTab; label: string; icon: typeof Sparkles; badge?: number }> = [
    { id: "chat", label: "Genie Chat", icon: Sparkles },
    { id: "browse", label: "Browse & Menu", icon: Store },
    { id: "optimizer", label: "Budget Optimizer", icon: Calculator },
    {
      id: "orders",
      label: "My Orders",
      icon: Package,
      badge: orders.filter((o) => o.status !== "DELIVERED" && o.status !== "CANCELLED").length || undefined,
    },
    { id: "security", label: "Security Monitor", icon: ShieldAlert },
    { id: "mcp", label: "MCP Tools", icon: Plug, badge: mcpTools.length || undefined },
    { id: "profile", label: "Profile & Safety", icon: UserCog },
  ];

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#FAF7F2]">
      {/* Left Sidebar (Crisp Light Theme) */}
      <nav className="hidden w-[250px] shrink-0 flex-col border-r border-[#EAE4DA] bg-white md:flex">
        <div className="flex items-center gap-2.5 border-b border-[#EAE4DA] px-4 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow-xs">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <p className="font-display text-sm font-extrabold text-[#1C1917]">Twiggy Genie</p>
            <p className="flex items-center gap-1 text-[10px] font-semibold text-emerald-700">
              <ShieldCheck className="h-3 w-3" />
              {IS_STATIC_DEMO ? "SAFE Demo Mode" : "SAFE Commerce"}
            </p>
          </div>
        </div>

        <div className="p-3">
          <button
            onClick={() => {
              setActiveConvId(undefined);
              setMessages([]);
              setTab("chat");
            }}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-orange-50 px-3 py-2.5 text-xs font-bold text-orange-700 ring-1 ring-orange-200 transition hover:bg-[#EA580C] hover:text-white"
          >
            <MessageSquarePlus className="h-4 w-4" />
            New Conversation
          </button>
        </div>

        <div className="space-y-1 px-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-xs font-semibold transition ${
                  active
                    ? "bg-[#FAF7F2] text-orange-700 ring-1 ring-[#EAE4DA]"
                    : "text-[#57534E] hover:bg-[#FAF7F2] hover:text-[#1C1917]"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className={`h-4 w-4 ${active ? "text-orange-600" : "text-[#A8A29E]"}`} />
                  {item.label}
                </span>
                {item.badge !== undefined && (
                  <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-bold text-orange-800">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Previous Conversations */}
        <div className="mt-4 flex-1 overflow-y-auto border-t border-[#EAE4DA] px-3 py-3">
          <p className="mb-2 px-2 text-[10px] font-bold tracking-wider text-[#A8A29E] uppercase">
            Recent Chats
          </p>
          <div className="space-y-1">
            {conversations.length === 0 ? (
              <p className="px-2 text-[11px] text-[#A8A29E]">No conversations yet</p>
            ) : (
              conversations.slice(0, 10).map((c) => (
                <button
                  key={c.id}
                  onClick={() => void openConversation(c.id)}
                  className={`block w-full truncate rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                    activeConvId === c.id
                      ? "bg-orange-50 font-semibold text-orange-800"
                      : "text-[#57534E] hover:bg-[#FAF7F2]"
                  }`}
                >
                  {c.title}
                </button>
              ))
            )}
          </div>
        </div>

        {/* User Profile Chip */}
        <div className="border-t border-[#EAE4DA] bg-[#FCFBF9] p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-xs font-bold text-[#1C1917]">{user.name}</p>
              <p className="truncate text-[10px] text-[#78716C]">
                {user.city} • Budget ₹{user.budget}
              </p>
            </div>
            <button
              onClick={handleLogout}
              title="Sign out"
              className="rounded-lg p-1.5 text-[#78716C] hover:bg-rose-50 hover:text-rose-700"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-1">
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-700 ring-1 ring-emerald-200">
              {user.diet}
            </span>
            {user.allergens.map((a) => (
              <span
                key={a}
                className="rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-semibold text-orange-800 ring-1 ring-orange-200"
              >
                No {a}
              </span>
            ))}
          </div>
        </div>
      </nav>

      {/* Main Content */}
      <main className="relative flex min-w-0 flex-1 flex-col">
        {/* Mobile Top Navigation */}
        <header className="flex items-center justify-between border-b border-[#EAE4DA] bg-white px-4 py-2.5 md:hidden">
          <span className="font-display text-sm font-extrabold text-[#1C1917]">Twiggy Genie</span>
          <div className="flex gap-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`rounded-lg p-2 ${
                    tab === item.id ? "bg-orange-50 text-orange-700" : "text-[#78716C]"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </button>
              );
            })}
          </div>
        </header>

        <div className="min-h-0 flex-1">
          {tab === "chat" && (
            <GenieChatView
              user={user}
              messages={messages}
              sending={sending}
              onSendMessage={handleSendMessage}
              onAddDish={handleAddRecommendedDish}
              onConfirmOrder={handleConfirmOrder}
              onCancelPreview={() => void handleSendMessage("cancel")}
            />
          )}
          {tab === "browse" && (
            <BrowseView user={user} meta={meta} onAddDish={handleAddDishById} />
          )}
          {tab === "optimizer" && (
            <BudgetOptimizerView
              user={user}
              meta={meta}
              onAddCombo={async (items) => {
                setCartBusy(true);
                try {
                  for (const item of items) {
                    const res = await api.addToCart(item.dishId, 1, false);
                    setCart(res.cart);
                  }
                  setActivePreview(null);
                  notify(`Added ${items.length}-item combo to cart!`);
                } catch (err) {
                  notify(err instanceof Error ? err.message : "Could not add combo", "error");
                } finally {
                  setCartBusy(false);
                }
              }}
            />
          )}
          {tab === "security" && <SecurityDashboardView />}
          {tab === "orders" && (
            <OrdersView
              orders={orders}
              onRefresh={() => void refreshOrders()}
              onOrderUpdate={handleOrderUpdate}
              onCancelOrder={handleCancelOrder}
            />
          )}
          {tab === "mcp" && (
            <McpToolsView
              tools={mcpTools}
              onCartChanged={() => {
                void refreshCart();
                void refreshOrders();
              }}
            />
          )}
          {tab === "profile" && (
            <ProfileView
              user={user}
              memory={memory}
              onProfileUpdated={(updated) => {
                setUser(updated);
                setActivePreview(null);
                void refreshCart();
              }}
              onSwitchEvalUser={(token, evalUser) => {
                void handleAuthenticated(token, evalUser);
                notify(`Switched to fresh eval profile: ${evalUser.name}`);
              }}
            />
          )}
        </div>

        {/* Toast Notification */}
        {toast && (
          <div
            className={`animate-fade-up fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-full px-4 py-2 text-xs font-bold shadow-lg ${
              toast.tone === "error"
                ? "bg-rose-600 text-white"
                : "bg-[#1C1917] text-white"
            }`}
          >
            {toast.text}
          </div>
        )}
      </main>

      {/* Right Sidebar: Live Cart */}
      <div className="hidden lg:block">
        <CartSidebar
          cart={cart}
          activePreview={activePreview}
          busy={cartBusy}
          onSelectCart={handleSelectCart}
          onUpdateQty={handleUpdateQty}
          onClearCart={handleClearCart}
          onPreviewOrder={handlePreviewOrder}
          onConfirmOrder={handleConfirmOrder}
          onDismissPreview={() => setActivePreview(null)}
        />
      </div>
    </div>
  );
}
