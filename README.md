# FreshFarma — Autonomous, Privacy-First Direct Farm-to-Customer E-Commerce Platform

## 1. Project Title
**FreshFarma — Autonomous, Privacy-First Direct Farm-to-Customer E-Commerce Platform**

## 2. Chosen Vertical
**Industries:** AgriTech, Hyperlocal Supply Chain & Direct-to-Consumer E-Commerce

## 3. Problem Identified
India's fresh produce supply chain suffers from three interlocking failures:
1. **Middleman Margin Erosion:** Smallholder farmers and Farmer Producer Organizations (FPOs) typically receive only 25%–38% of retail value due to multi-tier mandi intermediaries.
2. **Post-Harvest Spoilage Loss:** Nearly 18%–25% of perishable vegetables and leafy greens spoil in transit or stall on shelves because pricing remains static as produce ages.
3. **PII Exposure in AI Workflows:** Consumer dietary prompts frequently contain phone numbers, UPI IDs, and email addresses that risk leaking into external LLM APIs without client-side sanitization.

## 4. Target Audience
- **Urban Residential Society Households:** Families seeking traceable, chemical-free morning harvests delivered via scheduled society cold-chain micro-hubs.
- **Local Smallholder Farmers & FPOs:** Growers across Maharashtra, Karnataka, and Kerala who need transparent 89% direct payouts and automated rescue discounting before spoilage.

## 5. Proposed Solution
FreshFarma implements a **4-stage autonomous farm-to-customer pipeline**:
1. **Morning Harvest Telemetry:** FPO batches enter the catalog with exact origin, harvest age, stock weight, and a normalized `decayScore` (`0.00`–`1.00`).
2. **Freshness-Decay Flash Pricing:** Any batch exceeding `decayScore > 0.60` automatically triggers a 25%–35% Flash Rescue discount in integer paise to clear inventory before spoilage.
3. **Privacy-First Autonomous Basket Planning:** Customer preferences are scrubbed client-side (`sanitizePii`) to mask Indian mobile numbers, UPI handles, emails, and HTML tags before calling the server-side Gemini AI route (`POST /api/optimize-basket`), backed by an instant deterministic $O(N \log N)$ offline fallback.
4. **89% Direct Fair-Trade Settlement:** Every cart checkout calculates an exact integer-paise split (`89%` direct to farmer, `7%` cold-chain logistics, `4%` platform reserve) routed to scheduled residential society cold-chain drop slots.

## 6. Approach and Logic
### Pipeline Workflow
```text
[FPO Morning Harvest] ---> [Decay Telemetry (> 0.60)] ---> [Integer-Paise Flash Price]
                                                                    |
[Customer Preferences] --> [Client PII Sanitizer]                   v
        |                  (Masks +91, UPI, Email, HTML) --> [Smart Basket Planner]
        |                                                    /                   \
        v                                            (Online: Gemini)    (Offline: Greedy O(N log N))
[Fair-Trade Cart Drawer] <--- [Validated Basket Allocations] <---/
        |
        v
[89% Farmer Payout | 7% Cold Chain | 4% Platform] ---> [Society Cold-Chain Micro-Hub Drop]
```

### Core Algorithmic & Security Invariants
- **Integer-Paise Rule:** All currency values are stored and calculated strictly in integer paise (`Math.round(inr * 100)`), eliminating IEEE-754 floating-point rounding drift.
- **Freshness-Decay Threshold:** `decayScore > 0.60` activates flash discounting (`25%` for `0.61–0.79`, `35%` for `>= 0.80`); `decayScore <= 0.60` stays at base harvest price.
- **$O(N \log N)$ Basket Selection:** Eligible produce is ranked once by nutrition-per-rupee density, freshness-rescue priority, and preference keyword match, then greedily allocated strictly within `budgetPaise`.
- **Zero-Trust Security Rules:** `process.env.GEMINI_API_KEY` stays strictly server-side inside `api/optimize-basket.ts`; static regex literals prevent ReDoS; HTML tags are stripped; no `dangerouslySetInnerHTML`; strict CSP and security headers are enforced via `vercel.json`.

## 7. Technology Stack
- **Frontend:** React 19, TypeScript (strict mode), Tailwind CSS v4, Lucide React
- **Build & Tooling:** Vite 8, ESLint 10, TypeScript 7
- **AI Engine:** Google Gemini API (`@google/genai`, `gemini-4-hydrogen`) executed strictly server-side
- **Testing:** Vitest, JSDOM, React Testing Library, User Event
- **Deployment & Security:** Vercel Serverless Functions (`api/optimize-basket.ts`) + `vercel.json` HTTP security headers

## 8. How It Works
- **Marketplace Storefront:** Displays morning-harvested produce cards with origin metadata, freshness flash discounts, live search, category tabs (`All`, `Vegetables`, `Fruits`, `Greens`, `Pantry & Roots`), organic-only filtering, and instant `+ Add` cart updates announced via `aria-live="polite"`.
- **Autonomous Smart Basket Planner:** Accessible modal (`Escape` to close) where users enter weekly INR budget, household size, organic toggle, and dietary notes with a live sanitized-PII preview. Queries `/api/optimize-basket` or falls back automatically to `optimizeBasketOffline`.
- **Fair-Trade Cart Drawer:** Slide-over drawer (`Escape` to close) with quantity steppers, society cold-chain drop slot selection, and live `89% / 7% / 4%` integer-paise revenue breakdown.
- **Farmer & Admin Operations Desk:** Displays real-time harvest decay scores, active flash rescue batches, projected FPO direct earnings, and society micro-hub crate utilization.

## 9. Deployment Instructions (Running Locally)
```bash
git clone <PUBLIC_GITHUB_REPOSITORY_URL>
cd freshfarma
npm install
cp .env.example .env
# Add your GEMINI_API_KEY in .env
npm test
npm run lint
npm run build
npm run dev
```

## 10. Assumptions and Limitations
- Catalog inventory and residential society cold-chain slots are modeled as deterministic local datasets for fast offline-capable evaluation; production deployments connect these modules to live FPO warehouse APIs and UPI payment webhooks.
- If `GEMINI_API_KEY` is absent or upstream Gemini quotas are reached, the Smart Basket planner transparently switches to the local $O(N \log N)$ deterministic greedy optimizer without blocking checkout.
- Payout splits (`89% / 7% / 4%`) reflect gross item subtotal calculations prior to external payment gateway settlement fees.

## 11. Live Application Link
- **Live Application:** `https://freshfarma.vercel.app/`
- **Public GitHub Repository:** `https://github.com/your-org/freshfarma`
