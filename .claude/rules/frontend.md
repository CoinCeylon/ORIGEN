---
paths:
  - "apps/web/**"
---
# Frontend rules (M5)
- Next.js 15 App Router, TypeScript, Tailwind, TanStack Query, react-hook-form + zod schemas from @cop/shared.
- All API calls go through the one typed client in apps/web/src/lib/api; no fetch in components.
- Mock mode via MSW fixtures that match shared types.
- Long operations use SSE (/events) and show the step timeline.
- One <CheckRow> component renders every CheckState. Never show a single green "authentic" badge if any check is not valid.
- Buyer portal shows only VerifyResult fields. Colour + icon + text for every state.
