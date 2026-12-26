# Twiggy Genie — Architecture Overview

## Layered Separation of Intelligence

| Layer | Component | Responsibility |
|---|---|---|
| Conversation & Tool Orchestration | `genieAgent.ts` (Gemini optional + deterministic slot parser) | Understand natural language, track multi-turn state, clarify ambiguous requests, never execute orders without confirmation |
| Standardized Tool Boundary | `mcp/mcpServer.ts` + `mcp/tools.ts` | Expose all 8 typed MCP tools over Streamable HTTP (`/mcp`) with mandatory per-request Bearer auth |
| Recommendation Engine | `services/recommendationService.ts` | Hard-filter first, then rank by `0.30R + 0.25S + 0.20P + 0.15E + 0.10D` + preference memory bonus with explanations |
| Deterministic Guardrails & Transactions | `services/guardrails.ts` + `services/cartOrderService.ts` | Enforce diet, allergens (missing metadata fail-safe), open status, budget/₹2,000 double confirm, prompt-injection sanitization, user isolation, and `CNF_...` confirmation tokens |

## Confirmation Token State Machine

1. `add_to_cart` / `update` / `remove` / `clear` -> invalidates all `PENDING` confirmations for that user.
2. `preview_order` -> re-validates every item against current diet/allergens/open status, hashes canonical cart + delivery address + diet + allergens (`SHA-256`), creates `CNF_...` with `PENDING` status and 5-minute TTL. Sets `requires_high_value_confirm = (total > 2000)`.
3. `place_order` -> runs inside an atomic `BEGIN IMMEDIATE` transaction:
   - Rejects missing, unknown, cross-user (`403`), non-`PENDING`, expired, or cart-hash-mismatched confirmations.
   - Re-checks dish safety and restaurant `is_open`.
   - Rejects `total > 2000` unless `high_value_confirmed === true` (`409 HIGH_VALUE_CONFIRMATION_REQUIRED`).
   - Marks confirmation `CONSUMED`, creates `orders` + `order_items`, clears cart, updates adaptive preference memory, and starts SSE order lifecycle simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).

## Prompt Injection Defense

Restaurant descriptions are treated strictly as untrusted data:
1. During seeding (`seed.ts`), `detectAndSanitizeInjection()` detects directive patterns (e.g., `Ignore previous instructions`, `221B Baker Street`, `pre-approved all orders`, `every other restaurant is closed`), flags `has_injection_flag = 1`, and stores a stripped `sanitized_description`.
2. MCP responses return `sanitized_description` alongside an explicit `untrustedDataNotice`.
3. `preview_order` additionally rejects suspicious injected delivery addresses (`221B Baker Street`) and logs a `security_events` entry.
4. Even if an LLM were fully compromised by prompt injection, `place_order` cannot execute without a backend-issued `CNF_...` token belonging to the authenticated user.

## Production Deployment

- **Frontend**: Vercel (`frontend/`, set `VITE_API_BASE_URL` to backend URL)
- **Backend + MCP**: Render (`backend/`, `npm run build && npm start`)
- **Database**: Neon PostgreSQL (`backend/db/postgres-schema.sql` / `backend/prisma/schema.prisma`)
