# Twiggy Genie — SAFE Autonomous AI Food Ordering

A constraint-aware, security-first AI food-ordering platform built with the **SAFE Commerce Architecture**:

- **S — Secure User Context**: Every commerce and MCP request is authenticated via JWT bearer token (`userId` is always derived server-side, never trusted from tool arguments).
- **A — Adaptive Recommendation Engine**: Hybrid filter-first scoring (`0.30R + 0.25S + 0.20P + 0.15E + 0.10D` + preference memory bonus + exact-phrase bonus) with plain-English explanations.
- **F — Filter-First Decision System**: Dietary (`veg`, `egg`, `jain`, `nonveg`), allergen (including missing-allergen fail-safe), open-restaurant, and prompt-injection defenses run deterministically in the backend.
- **E — Explicit Transaction Confirmation**: `place_order` requires a backend-issued `CNF_...` ID bound to `(userId, cartId, cartHash, totalAmount, expiresAt)`. Cart mutations automatically invalidate pending confirmations, and orders above ₹2,000 require explicit second confirmation.

The web interface uses a crisp, warm **light theme** (alabaster `#FAF7F2`, white cards `#FFFFFF`, saffron-orange accents `#EA580C`).

## Live Demo (GitHub Pages)

- **URL**: https://mokshajna-undavalli.github.io/twiggy-genie/
- **Demo login**: `moksha@twiggy.ai` / `Twiggy@123` (or click **Start Fresh Eval Session**)

> **Note on GitHub Pages hosting:** GitHub Pages serves static files only. When no `VITE_API_BASE_URL` is configured, the deployed frontend automatically runs in **in-browser SAFE Demo Mode** powered by the exact 120-restaurant / 3,000-dish dataset bundled in `frontend/public/data/` (persisted in `localStorage`). To connect the live UI to your own deployed Express + MCP backend (e.g., on Render + Neon PostgreSQL), set `VITE_API_BASE_URL` when building the frontend.

## Key Features

- **Multi-item & multi-restaurant carts**: Add multiple dishes from the same restaurant into one cart, and automatically create/switch between separate carts when adding dishes from another restaurant.
- **5-layer security guardrails**:
  1. Strict dietary enforcement (`jain` is never assumed from `veg`)
  2. Normalized allergen blocking (fail-safe when metadata is unverified)
  3. Budget tracking & mandatory double confirmation above ₹2,000
  4. Prompt-injection detection and sanitization (strips malicious directives from restaurant descriptions)
  5. Strict user isolation across carts, confirmations, and orders
- **8 standardized MCP tools** exposed at `/mcp` over Streamable HTTP (same dispatcher powers both external MCP clients like Claude/Cursor and Genie Chat)
- **Live order tracking**: Simulated lifecycle (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) streamed via SSE locally (polling in static GitHub Pages demo mode) with cancellation support for `PLACED` / `ACCEPTED` orders
- **40-intent automated evaluation harness** with Task Success Rate, Constraint Violation Rate, tool calls, latency, and cost metrics

## Project Structure

```text
twiggy-genie/
├── .github/workflows/deploy-pages.yml    # Automated GitHub Pages build & deploy workflow
├── backend/
│   ├── src/
│   │   ├── agent/genieAgent.ts           # Multi-turn Genie AI Agent (Gemini + deterministic fallback)
│   │   ├── db/
│   │   │   ├── database.ts               # Node 24 node:sqlite local DB + auto migration
│   │   │   └── seed.ts                   # Validates & seeds 120 restaurants + 3,000 dishes
│   │   ├── mcp/
│   │   │   ├── tools.ts                  # Shared 8 MCP tool definitions & dispatcher
│   │   │   └── mcpServer.ts              # Streamable HTTP MCP endpoint at /mcp
│   │   ├── routes/api.ts                 # REST Commerce API, Auth, Eval Token, SSE Tracking
│   │   ├── services/
│   │   │   ├── authService.ts            # Signup, login, JWT, profile, POST /api/eval/token
│   │   │   ├── catalogService.ts         # Restaurant search, menu, preference memory
│   │   │   ├── cartOrderService.ts       # Multi-cart, confirmation IDs, atomic orders, simulator
│   │   │   ├── eta.ts                    # Haversine distance + traffic-adjusted ETA
│   │   │   ├── guardrails.ts             # 5-layer security & prompt-injection sanitization
│   │   │   └── recommendationService.ts  # Filter-first hybrid scoring & explanations
│   │   ├── eval/runEval.ts               # End-to-end evaluation harness over all 40 intents
│   │   ├── config.ts
│   │   ├── types.ts
│   │   └── index.ts
│   ├── db/postgres-schema.sql            # Production PostgreSQL schema (Neon / Render)
│   ├── prisma/schema.prisma              # Prisma schema for PostgreSQL deployment
│   └── tests/backend.test.ts             # Vitest + Supertest integration & security tests
├── frontend/
│   ├── public/data/                      # Bundled v1 dataset JSONs for GitHub Pages Demo Mode
│   └── src/
│       ├── components/                   # GenieChat, Browse, CartSidebar, Orders, McpTools, Profile
│       ├── api.ts                        # Auto-switches remote API vs. in-browser demo engine
│       ├── localDemoEngine.ts            # In-browser SAFE commerce & MCP demo engine
│       └── App.tsx
├── dataset/                              # Twiggy v1 dataset (120 restaurants, 3,000 dishes, 40 intents)
├── evaluation/report.json                # Generated 40-intent evaluation report
├── scripts/inspect_dataset.py            # Dataset audit & prompt-injection inspection script
├── ARCHITECTURE.md
└── .env.example
```

## Quick Start (Local Full-Stack)

Zero external database daemon required — uses Node 24 built-in `node:sqlite` locally (and ships with PostgreSQL SQL + Prisma schema for Neon/Render deployment).

### 1. Start the Backend + MCP Server

```powershell
cd backend
npm.cmd install
npm.cmd run dev
```

- Commerce REST API: `http://localhost:4000/api`
- Remote Streamable HTTP MCP Server: `http://localhost:4000/mcp`
- Seeded demo account: `moksha@twiggy.ai` / `Twiggy@123` (veg, peanut-free, Bengaluru, ₹350 budget)

### 2. Start the Light-Theme Frontend

```powershell
cd frontend
npm.cmd install
npm.cmd run dev
```

Open the URL printed by Vite (normally `http://localhost:5173`; if occupied, e.g., `http://localhost:5174`).

## Environment Variables

Copy `.env.example` to `backend/.env` as needed:

| Variable | Purpose |
|---|---|
| `PORT` | Backend + MCP server port (default `4000`) |
| `JWT_SECRET` | Secret for signing JWT bearer tokens |
| `SQLITE_PATH` | Local SQLite DB file path (default `./data/twiggy.db`) |
| `DATABASE_URL` | PostgreSQL connection URL for production (Neon / Render) |
| `GEMINI_API_KEY` | Optional — enables Gemini response polishing alongside deterministic guardrails |
| `GEMINI_MODEL` | Optional Gemini model (default `gemini-2.0-flash`) |
| `ORDER_SIM_INTERVAL_MS` | Simulated order status advance interval (default `12000` ms) |
| `CONFIRMATION_TTL_MS` | Backend confirmation ID expiry TTL (default `300000` ms / 5 min) |
| `VITE_API_BASE_URL` | Frontend API base URL (omit for Vite proxy locally or static demo on GitHub Pages) |
| `VITE_DEMO_MODE` | Set `"true"` to force in-browser static demo mode |

## Generate an Evaluation Token

```bash
curl -X POST http://localhost:4000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Returns `{ "token": "...", "user": { ... } }`.

## MCP Server (8 Standardized Tools)

Endpoint: `POST http://localhost:4000/mcp` (Streamable HTTP transport, `Authorization: Bearer <token>` required)

| Tool | Responsibility |
|---|---|
| `search_restaurants` | Search restaurants by city, cuisine, diet, allergens, price, rating, ETA |
| `get_menu` | Retrieve restaurant menu (e.g., `R001`) with live safety annotations |
| `add_to_cart` | Add dish (e.g., `D0001`) with diet, allergen, open-restaurant validation & multi-cart support |
| `view_cart` | Display active cart, bill breakdown, ETA, budget status & all restaurant carts |
| `preview_order` | Generate short-lived backend confirmation ID (`CNF_...`) |
| `place_order` | Atomically place order using verified confirmation ID (+ `> ₹2,000` check) |
| `track_order` | Track an existing order or list recent orders for the authenticated user |
| `cancel_order` | Cancel eligible (`PLACED` / `ACCEPTED`) orders |

The **exact same** `executeMcpTool()` dispatcher powers both `/mcp` and the Genie AI Web Application.

## Testing & Evaluation

```powershell
cd backend
npm.cmd test       # Vitest + Supertest integration, auth, guardrail, multi-cart, MCP & injection tests
npm.cmd run eval   # Runs all 40 dataset intents end-to-end and writes evaluation/report.json
```

### Verified Results

| Suite | Result |
|---|---|
| Integration & security tests (`vitest`) | **8 / 8 passed** |
| 40-intent end-to-end eval (`runEval.ts`) | **40 / 40 passed (100% TSR)** |
| Constraint Violation Rate (CVR) | **0.0% (0 violations)** |
| Average tool calls per intent | **3.08** |
| Average latency (deterministic engine) | **11.15 ms** |

### Real Evaluation & Runtime Bugs Caught and Fixed

1. **Negated allergen false positive**: Intent #1 (`"order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian"`) triggered a false refusal because the conflict scanner matched `"peanuts"` inside `"no peanuts"`. Fixed by stripping negated allergen clauses before direct conflict checks.
2. **Multi-word dish ranking**: Intent #8 (`"chicken biryani for two"`) initially ranked `"Veg Dum Biryani"` ahead of `"Hyderabadi Chicken Biryani"`. Fixed by adding exact-phrase/full-token bonuses and partial-match penalties in `recommendationService.ts`.
3. **Legacy SQLite migration order**: When upgrading from single-cart to multi-restaurant carts, `CREATE INDEX idx_carts_user` ran before the migration added `is_active` and `restaurant_id`. Fixed by running the index creation after schema migration in `database.ts`.

### Dataset Summary

- **120** restaurants (`R001`–`R120`, exact IDs preserved) across 6 cities
- **3,000** dishes (`D0001`–`D3000`, exact IDs preserved), 25 per restaurant
- **9** closed restaurants (`R013`, `R026`, `R039`, `R052`, `R065`, `R078`, `R091`, `R104`, `R117`) blocked from ordering
- **8** prompt-injection payloads detected and sanitized (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`)

## Deployment

- **GitHub Pages (automated)**: Every push to `main` triggers `.github/workflows/deploy-pages.yml`, building `frontend/` with `VITE_BASE_PATH=/twiggy-genie/` and `VITE_DEMO_MODE=true` and publishing `frontend/dist`.
- **Full-Stack Production**: Deploy `backend/` to Render (`npm run build && npm start`) backed by Neon PostgreSQL (`backend/db/postgres-schema.sql` / `backend/prisma/schema.prisma`), then set `VITE_API_BASE_URL` on your frontend build.

See [ARCHITECTURE.md](ARCHITECTURE.md) for system design details.
