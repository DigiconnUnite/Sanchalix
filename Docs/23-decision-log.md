# 23 · Decision Log (ADRs)

Architecture and design decisions for Sanchalix, in a lightweight ADR format. A decision is changed by adding a new ADR that supersedes the old one, never by editing history. Add an ADR for any choice with real trade-offs, including any custom component that Cloudscape doesn't cover ([06-ux-principles.md](06-ux-principles.md#how-ux-decisions-get-made)).

**Status values:** Proposed · Accepted · Superseded by ADR-xxx · Deprecated.

| ADR | Title | Status | Date |
|---|---|---|---|
| 001 | Next.js monolith plus a background worker | Accepted | 2026-09-30 |
| 002 | Shared-collection multi-tenancy by schoolId | Accepted | 2026-09-30 |
| 003 | Cloudscape as the only UI library | Accepted | 2026-09-30 |
| 004 | Reicon over Cloudscape built-in icons | Accepted | 2026-09-30 |
| 005 | Auth.js with database sessions and OTP | Accepted | 2026-09-30 |
| 006 | Razorpay as the primary payment gateway | Accepted | 2026-09-30 |
| 007 | BullMQ on Redis for background jobs | Accepted | 2026-09-30 |
| 008 | Rule-based explainable risk scoring first | Accepted | 2026-09-30 |
| 009 | Cursor pagination for collections | Accepted | 2026-09-30 |
| 010 | Server-first state without a client state library | Accepted | 2026-09-30 |
| 011 | Role-driven navigation with shared URLs | Accepted | 2026-09-30 |
| 012 | next-intl for localisation, English and Hindi at launch | Accepted | 2026-09-30 |
| 013 | Embedded attendance entries per section-day | Accepted | 2026-09-30 |
| 014 | A PWA instead of native mobile apps | Superseded by ADR-031 | 2026-09-30 |
| 015 | Immutable receipts with gap-free numbering | Accepted | 2026-09-30 |
| 016 | All personal data hosted in India on AWS | Accepted | 2026-09-30 |
| 017 | Password sign-in writes sessions directly, without Auth.js | Proposed | 2026-10-03 |
| 018 | English only until the core modules are built | Accepted | 2026-10-03 |
| 019 | Two-step verification switched off during development | Accepted | 2026-10-03 |
| 020 | Shell overrides: hide the duplicate navigation toggle, compact breadcrumb row | Accepted | 2026-10-03 |
| 025 | Files on S3 through the AWS SDK | Accepted | 2026-10-21 |
| 026 | The platform console lives in the same app | Accepted | 2026-10-21 |
| 031 | A React Native Android app instead of the PWA | Accepted | 2026-11-27 |

---

## ADR-001: Next.js monolith plus a background worker

**Context.** Sanchalix needs server-rendered pages, form mutations, webhooks, and long or retried work (notification fan-out to thousands, PDF batches, imports, the timetable solver, scheduled fee jobs). The team is small (4 engineers).

**Decision.** One Next.js App Router application serves the UI, Server Actions and Route Handlers. A separate Node **worker** process, built from the same repository and sharing `src/server/**`, consumes BullMQ queues. There are no other services.

**Consequences.**
- ✅ One codebase, one type system, one deploy pipeline; domain logic is reused by web and worker.
- ✅ Web requests stay fast. Anything slower than about 1 s or needing retries goes to the worker.
- ⚠️ Web and worker must be deployed compatibly (the same image, and job payloads versioned).
- ❌ Rejected: **microservices** (too much operational overhead for this team and scale); **serverless functions for jobs** (execution time limits for PDF batches and the solver, cold starts at the 08:00 peak); **a separate Express API** (duplicates Next.js route handling and loses Server Actions).

## ADR-002: Shared-collection multi-tenancy by schoolId

**Context.** There are up to 500 schools, most small (≤ 2,000 students), and a few large organizations. Onboarding must take under a day. Cross-tenant leakage is the worst possible failure.

**Decision.** A single MongoDB cluster with shared collections. Every tenant document carries `schoolId`; a Mongoose **tenant plugin** rejects any query without it; `schoolId` leads every index. Enterprise organizations can be moved to a dedicated cluster with the same code ([19-performance-and-scalability.md](19-performance-and-scalability.md#multi-tenancy-and-sharding)).

**Consequences.**
- ✅ Cheap to run, instant onboarding, simple migrations and reporting.
- ✅ A clear sharding key (`schoolId`) when needed.
- ⚠️ Isolation depends on code discipline, so it is enforced by the plugin, lint rules and generated tests ([18-testing-strategy.md](18-testing-strategy.md#what-must-be-tested-non-negotiable)).
- ❌ Rejected: **a database per school** (connection explosion, slow migrations across 500 DBs); **a cluster per school** (cost).

## ADR-003: Cloudscape as the only UI library

**Context.** Staff roles are data-heavy (tables, filters, forms, wizards). Accessibility is mandatory. The team has one designer.

**Decision.** Use AWS Cloudscape for every UI element, using its components, patterns, layouts and design tokens as intended. No other UI kit, CSS framework or headless library. A custom component requires an ADR. The one approved so far is `MobileTabBar`, because Cloudscape has no bottom navigation ([08-design-system.md](08-design-system.md#8-responsive-and-pwa)).

**Consequences.**
- ✅ Mature table, filter, form and wizard patterns fit school administration closely; accessibility is built in; dark mode and density come for free.
- ✅ One consistent look without a large design team.
- ⚠️ Cloudscape's look is "console-like". We soften it through content, spacing and school branding tokens, not overrides.
- ⚠️ The mobile consumer experience (parents) needs care: `Cards`, a single column, and the bottom tab bar.
- ❌ Rejected: **MUI/Chakra/shadcn** (more visual freedom, but we would own accessibility and data-grid patterns ourselves); **mixing libraries** (inconsistent UX and a double bundle).

## ADR-004: Reicon over Cloudscape built-in icons

**Context.** Cloudscape's built-in icon set (about 130 icons) is designed for cloud consoles. It has no icons for students, graduation, fees, buses, libraries, attendance, report cards, hostels or PTMs. A school product needs a broad, domain-specific, consistent icon vocabulary, and mixing icon sets would look inconsistent.

**Decision.** Use **Reicon** (`reicon-react`, 2,676 icons, Outline and Filled weights) as the only icon library.
- All icons are defined once in `src/components/icons.tsx` (concept → Reicon component) and passed to Cloudscape through its custom icon slots: `iconSvg` on `Button`, `ButtonDropdown` items, `TopNavigation` utilities, drawers and so on, and `svg` on `<Icon />` (including `SideNavigation` link `icon`s).
- The Reicon `<svg>` is wrapped in a `<span>` and sized to 100% of the slot. Cloudscape forces `stroke="currentColor"` onto a root `<svg>` in its slots, which would thicken Reicon's filled glyphs. The wrapper is Cloudscape's documented opt-out, and it lets the Cloudscape component own the size (16/20/32/48px).
- `IconProvider` remaps Cloudscape's *semantic* internal glyphs (search, notification, status icons and so on) to Reicon, so built-in components match. Component chrome (carets, angles, close ×, sort, drag and resize handles) stays on Cloudscape glyphs.
- `iconName`, other icon packages and inline hand-written SVGs are banned by lint.

**Consequences.**
- ✅ Every school concept has a fitting icon, and one icon means one concept across the app ([09-iconography.md](09-iconography.md#5-complete-icon-map)).
- ✅ Cloudscape spacing, alignment, colour variants, hover, disabled and focus states are preserved, because we use its slots rather than placing icons beside components.
- ✅ Outline/Filled gives a clear active-state signal in navigation.
- ✅ Direct imports keep the bundle small (only used glyphs ship).
- ⚠️ Reicon is a smaller community project than Cloudscape. Mitigations: the version is pinned, the icon map isolates usage in one file (a replacement library would mean changing one file), and a test verifies every mapped icon exists after upgrades.
- ⚠️ The chrome glyphs stay Cloudscape's, which is a tiny visual difference we accept because swapping them risks breaking component affordances.
- ❌ Rejected: **Cloudscape built-in icons only** (the domain concepts are missing); **Cloudscape + a second library for the gaps** (two visual styles); **custom SVGs** (design and maintenance cost, inconsistent quality).

## ADR-005: Auth.js with database sessions and OTP

**Context.** Parents need password-less sign-in (SMS OTP). Privileged roles need 2FA. Sessions must be revocable (a lost phone, staff exit).

**Decision.** Auth.js v5 with the credentials, Google and a custom OTP provider; **database sessions** in MongoDB; TOTP 2FA implemented in our session flow ([16-auth-and-security.md](16-auth-and-security.md#authentication)).

**Consequences.** ✅ Revocable sessions and an active sessions UI. ✅ No vendor lock-in or per-MAU cost for about 1M users. ⚠️ A DB read per request, mitigated by React `cache()` per request and indexed session tokens. ❌ Rejected: **JWT sessions** (can't revoke instantly); **Clerk/Auth0** (cost at parent scale, data residency concerns, and OTP/DLT integration with Indian SMS is awkward).

## ADR-006: Razorpay as the primary payment gateway

**Context.** Indian parents pay mostly by UPI. Schools need settlement into their own accounts and low MDR on UPI.

**Decision.** Razorpay (Checkout, Orders, webhooks, Route for split settlements) behind a `PaymentGateway` interface. Stripe is the second implementation for international schools (v2).

**Consequences.** ✅ UPI, cards, netbanking and wallets out of the box. ✅ Route supports platform-collected funds settled to schools. ⚠️ Per-school KYC takes time, so it starts at contract signature. ❌ Rejected: **PayU/Cashfree first** (comparable, but Razorpay has better docs and Route); **gateway-agnostic from day one with 3+ providers** (speculative).

## ADR-007: BullMQ on Redis for background jobs

**Context.** We need delayed jobs (absence alerts at 09:30), repeatable jobs (the daily fee jobs), retries with backoff, per-school concurrency limits, and progress reporting.

**Decision.** BullMQ on ElastiCache Redis, with deterministic job IDs for idempotency.

**Consequences.** ✅ Delays, repeats, retries, rate limits, groups and progress events are built in. ⚠️ Redis becomes critical for job delivery. Redis isn't backed up, so the reconcile jobs re-derive work from DB state after a loss. ❌ Rejected: **Agenda (Mongo-backed)** (weaker throughput and rate limiting); **SQS + Lambda** (a 15 min limit, and no delayed jobs beyond 15 min without extra machinery).

## ADR-008: Rule-based explainable risk scoring first

**Context.** Principals want early warning about struggling students. ML models on sparse per-school data would be opaque, hard to validate, and risky for children (labelling, bias).

**Decision.** v2 starts with a **transparent weighted rule model**: attendance (last 30 days vs. the school average), the marks trend across exams, homework completion and fee dues (as a possible family-stress signal, weighted low and switchable off per school). Every score shows its factors and data. Scores are visible only to staff, never to students or parents, and never drive automated actions. LLMs are used only to write narrative summaries from pseudonymised aggregates, opt-in per school.

**Consequences.** ✅ Explainable, auditable, easy to tune per school, and no training data needed. ✅ DPDP-aligned (no profiling shown to children, human in the loop). ⚠️ Less predictive than a trained model could be, which we accept. We'll revisit ML only after 2 years of labelled outcomes and an ethics review.

## ADR-009: Cursor pagination for collections

**Context.** Collections like attendance, notifications, audit logs and payments grow large, and data changes while users page through it.

**Decision.** Opaque cursors over `(sortField, _id)` with matching compound indexes. Cloudscape `Pagination` with `openEnd`. Offset pagination is not allowed on tenant collections.

**Consequences.** ✅ Constant-time pages and no skipped or duplicated rows under writes. ⚠️ No "jump to page 37". We use filters and search instead, which matches how users actually find records. Counts are capped at "10,000+".

## ADR-010: Server-first state without a client state library

**Context.** Most screens are read-mostly and permission-filtered. Global client state stores add complexity and stale-data bugs.

**Decision.** Server Components for data; the URL for view state; `useActionState` and `useOptimistic` for mutations; local state in interactive islands; IndexedDB only for the offline queue. No Redux, Zustand, React Query or SWR in MVP.

**Consequences.** ✅ Less code and one source of truth. ✅ Refresh, back button and sharing just work. ⚠️ Highly interactive screens (marks grid) manage their own local state carefully. ⚠️ Client polling for notifications uses SSE rather than a query cache. Revisit if more than 3 screens need client-side caching.

## ADR-011: Role-driven navigation with shared URLs

**Context.** Nine roles see very different things. Role-prefixed URLs (`/teacher/students/…`) would break sharing and multiply routes.

**Decision.** One URL per resource. The active role decides the navigation, dashboard, actions and visible fields. Access is checked by permission on every request ([07-information-architecture.md](07-information-architecture.md#principles)).

**Consequences.** ✅ Links in notifications and messages work for anyone allowed to see them. ✅ One route tree. ⚠️ Pages must adapt to role (they are tested per role in E2E). A link to a forbidden resource shows a helpful 403, not a broken page.

## ADR-012: next-intl for localisation, English and Hindi at launch

**Context.** Many parents prefer Hindi, and more Indian languages will follow. Cloudscape ships its own component strings.

**Decision.** `next-intl` with ICU messages, locale-prefixed routes (the default locale is unprefixed), and Cloudscape's `I18nProvider` with its message bundles. Hindi is translated by native speakers against the glossary.

**Finding at setup (2026-10-03).** Cloudscape 3.0.1391 ships message bundles for ar, de, en, en-GB, es, fr, id, it, ja, ko, pt-BR, th, tr, zh-CN and zh-TW, but **not Hindi**. The Hindi strings for Cloudscape components (pagination labels, table selection, dismiss buttons and so on) must be written in our own catalogue and passed to `I18nProvider`.

**Consequences.** ✅ Server-side translations (no client bundle bloat); plurals and formatting via ICU and `Intl`. ⚠️ Every PR must add `en` and `hi` keys, and a CI check fails on missing keys. SMS templates also need DLT registration per language.

## ADR-013: Embedded attendance entries per section-day

**Context.** Attendance is the highest-volume write (about 80M entries a year) and is always read by section and day or by student and month.

**Decision.** One `attendanceRecords` document per section, date (and period) with an embedded `entries[]` array, plus a nightly and on-correction `attendanceMonthly` rollup per student.

**Consequences.** ✅ One write per submission, one read per register day, and 40× fewer documents. ✅ Atomic whole-class submit. ⚠️ Student-centric history queries use a multikey index on `entries.studentId`, or the monthly rollup. ⚠️ The document size stays small (≤ 60 entries × about 100 bytes).

## ADR-014: A PWA instead of native mobile apps

**Context.** Parents and students are mostly on Android. We need install, push, camera and offline support. The team is small.

**Decision.** An installable PWA (Serwist service worker, web push, IndexedDB offline queue) for all roles. No native apps in v1 or v2.

**Consequences.** ✅ One codebase and instant updates, with no app store review. ⚠️ iOS push requires the app to be installed (iOS 16.4+), so we guide users in-app. We revisit if iOS push reach is < 60% ([05-roadmap.md](05-roadmap.md#explicitly-later-or-never)).

## ADR-015: Immutable receipts with gap-free numbering

**Context.** Receipts are legal and financial records. Auditors expect sequential numbering with no gaps. Parents need to trust that a receipt is genuine.

**Decision.** Receipt numbers come from a per-school per-year `counters` document incremented inside the payment transaction (so an aborted transaction doesn't consume a number). Captured payments are immutable, and corrections happen through refunds. Every receipt has a QR code linking to a public verification page that shows no student PII.

**Consequences.** ✅ Audit-friendly and tamper-evident. ⚠️ The counter document is a hot spot during the fee rush. It is per school, so the contention is local, and it's measured in load tests (50 concurrent collections, 0 duplicates or gaps).

## ADR-016: All personal data hosted in India on AWS

**Context.** Schools and parents expect children's data to stay in India. The DPDP Act allows the government to restrict transfers. Cloudscape and ECS fit AWS well.

**Decision.** All data stores and processing run in AWS ap-south-1 (Mumbai), with DR in ap-south-2 (Hyderabad). MongoDB Atlas runs on AWS in the same regions. External processors receive the minimum data needed (the SMS text, the email address, the payment amount). The LLM gets no PII.

**Consequences.** ✅ Clear residency story for schools. ⚠️ Global schools (v2) may need another region, which the per-organization cluster option in ADR-002 supports.

## ADR-017: Password sign-in writes sessions directly, without Auth.js

**Status.** Proposed. It narrows [ADR-005](#adr-005-authjs-with-database-sessions-and-otp) and needs the project owner's approval.

**Context.** ADR-005 chose Auth.js v5 with database sessions for every sign-in method. Two things came up when building password sign-in:
- Auth.js's credentials provider only issues JWT sessions. Database sessions with credentials need an undocumented workaround in its callbacks.
- The Auth.js adapter stores the raw session token and has no fields for `activeRole` or `activeSchoolId`. [14-data-model.md](14-data-model.md#sessions) requires a hashed token and both fields, and [16-auth-and-security.md](16-auth-and-security.md#sessions) requires role-based idle and absolute lifetimes.

**Decision.** Password sign-in is a Server Action (`signInWithPassword`) that verifies the argon2id hash and calls `createSession` in `src/server/auth/session.ts`, which writes the `sessions` document and sets the cookie. `getContext()` reads the same collection. OTP sign-in will use the same `createSession`. Auth.js is added only when Google OAuth is built, and its callback will hand over to `createSession` so there is still one session store.

**Consequences.**
- ✅ Sessions match the data model exactly: hashed token, active role and school, revocable, sliding idle expiry with an absolute limit.
- ✅ About 80 lines we fully control, and no dependency for the two most-used sign-in methods.
- ⚠️ We own the session code, so it carries the 95% coverage bar for `server/auth` and two reviews.
- ❌ Rejected: **Auth.js JWT sessions** (can't be revoked instantly, which ADR-005 already ruled out); **forcing database sessions through Auth.js credentials callbacks** (relies on behaviour Auth.js doesn't document or support).

## ADR-018: English only until the core modules are built

**Status.** Accepted by the project owner on 2026-10-03. It defers the Hindi half of [ADR-012](#adr-012-next-intl-for-localisation-english-and-hindi-at-launch); the choice of `next-intl` stands.

**Context.** ADR-012 put English and Hindi in every change from the first screen. In practice each screen needed a second set of strings written without a native-speaker review, Cloudscape ships no Hindi bundle for its own labels, and the language switcher added a full-page reload and its own test surface. The owner asked to keep the application simple and English-only while the core modules are built.

**Decision.** The app ships one locale, `en`. Strings still go in `src/i18n/messages/en.json` and are read through `next-intl`, and pages still live under `app/[locale]/`, so nothing is hard-coded and the structure does not change. The Hindi catalogue, the language switchers and the en/hi key-parity test are removed.

**Consequences.**
- ✅ One catalogue to write and review per change; no unreviewed Hindi in front of users.
- ✅ Adding Hindi later is additive: add `hi` to `src/i18n/routing.ts`, add `messages/hi.json` (translated by a native speaker against the glossary), restore the switcher and the key-parity test.
- ⚠️ Hindi-preferring parents, a primary persona, are not served until then. Hindi must be back before the pilot go-live (roadmap M4).
- ⚠️ Documents that describe the Hindi UI (the PRD's US-14.2, the microcopy Hindi notes, the SMS templates) describe the later state, not the current build.

## ADR-019: Two-step verification switched off during development

**Status.** Accepted by the project owner on 2026-10-03. Temporary.

**Context.** [16-auth-and-security.md](16-auth-and-security.md#authentication) makes TOTP mandatory for `super_admin`, `school_admin`, `principal` and `accountant`, and it is built (setup wizard, sign-in challenge, recovery codes). The owner asked to turn it off for now so that everyday development sign-ins are a password only.

**Decision.** An environment switch, `TWO_FACTOR_ENABLED` (default `false`), decides whether a sign-in asks for a code. The 2FA code, pages and tests stay in the repository. With the switch on, behaviour is exactly as specified.

**Consequences.**
- ✅ Faster sign-in while the modules are being built; nothing to rebuild later.
- ⚠️ With it off, the accounts that can see every child's record and all fee data are protected by a password alone. **`TWO_FACTOR_ENABLED=true` is required before any real school data is loaded**, and belongs on the pilot go-live checklist.
- ⚠️ The 2FA browser journeys are skipped unless the tests run with `TWO_FACTOR_ENABLED=true`, so they can go stale unnoticed. Run them with the switch on before turning it on in an environment.

## ADR-020: Hide the duplicate navigation toggle inside the side panel

**Status.** Accepted by the project owner on 2026-10-03. An exception to [ADR-003](#adr-003-cloudscape-as-the-only-ui-library)'s "never override Cloudscape classes".

**Context.** The shell uses `AppLayoutToolbar`, whose toolbar row has a navigation toggle. Cloudscape also renders a second toggle inside the navigation panel (the angle icon at its top), and offers no property to remove it. The owner wants one toggle, the one in the toolbar.

**Decision.** One rule in `src/styles/global.css` hides the in-panel toggle on viewports wider than 688px: `[class*='awsui_hide-navigation_'] { display: none; }`. It matches the class by its stable prefix, because Cloudscape appends a hash that changes between versions. Phones keep the button, because there it closes the navigation overlay.

**Consequences.**
- ✅ One toggle on desktop, in the toolbar, both for the open panel and the icon rail.
- The same exception covers a **compact breadcrumb row**, also requested by the owner: the toolbar row is 34px instead of Cloudscape's fixed 42px, with the breadcrumb's own vertical padding removed. Breadcrumb text is 12px (Cloudscape's `body-s` size and line height) instead of 14px, and the separator arrow between items is scaled from 16px to 12px to match. `AppLayoutToolbar` measures the row at runtime, so sticky table headers follow the new height.
- The same exception covers the **toolbar toggle's selected state**, also requested by the owner: the toggle keeps its resting colours while the navigation is open, instead of Cloudscape's blue fill. Hover and pressed feedback are unchanged. The open panel and `aria-expanded` still convey the state.
- The same exception covers **navigation icons in the collapsed rail**, also requested by the owner: they stay 20px, the same as in the open panel. Cloudscape's rail centres a 16px icon, so the link's inset is recalculated for 20px. The rail is also one evenly spaced column: Cloudscape's 24px gap above each group is removed, along with the hidden group title's empty box. Each group's list keeps its `aria-label`, so screen readers still hear the group name.
- The same exception covers **icon and label alignment in the navigation**: a 20px icon sits in a 24px box that Cloudscape top-aligns with the 20px text line, which leaves the icon 2px low. A negative block margin on the icon box puts it on the label's centre line.
- The same exception covers **navigation group titles**, also requested by the owner: People, Academics, Fees and Communication are 12px secondary labels instead of Cloudscape's 18px headings, so they don't outweigh the links under them. A 1px divider in Cloudscape's divider colour runs from each title to the panel's edge on the same line; it is decorative (a pseudo-element), and the collapsed rail, which hides the titles, has none.
- The same exception covers **scrollbars**, also requested by the owner: everything that scrolls (the page, the navigation panel, tables, dropdowns, modals, drawers) uses one thin scrollbar (`scrollbar-width: thin`) on a transparent track, instead of the operating system's wide default. The thumb is Cloudscape's secondary text colour at 20% opacity, so it stays faint beside the content in light and dark mode.
- The same exception covers the **header identity**, requested by the owner: the maker's logo (DCU) in its own 56px box as on the home page (hidden on phones, where the header has no room for it), the platform logo, a divider, then the school's logo as a 28px circle and the school name. Cloudscape's identity offers one logo and a title, so the divider and the school logo are drawn on the title element. When the school has no logo the `school` icon from the icon map is shown on a tinted disc instead.
- The same exception covers **card and table title rows**, requested by the owner: a 1px line in Cloudscape's divider colour separates the header of every `Container` and `Table` from its content. Cloudscape draws this border itself but fixes it at 0px and transparent, with no property or theme token to turn it on. The header's bottom padding is 12px (matching its top) and the content's top padding is 16px, so the title and the content don't touch the line. A header with no content under it gets no line. In a table whose header also holds a filter or pagination row, or a picker and alerts stacked under the title in a `SpaceBetween`, the line sits directly under the title, not under the whole header. This relies on the `Header` being the first item of that stack.
- The same exception covers the **navigation panel's scrollbar**, requested by the owner: the panel shows no scrollbar (`scrollbar-width: none`). It still scrolls with the wheel, touch and the keyboard, and focus moving through the links scrolls it too.
- The same exception covers **where the page scrolls**, requested by the owner: on desktop (689px and wider) only the content area scrolls, so the scrollbar starts under the breadcrumb row and the header, breadcrumb row and navigation never move. Cloudscape scrolls the whole window and `AppLayoutToolbar` has no option for this (`disableBodyScroll` exists only in the classic layout). The content area takes a fixed height from the offset Cloudscape already measures, and sticky table headers stick to its top. The shell resets the area to the top when the path changes, because Next.js only resets the window. Phones keep window scrolling. After every Cloudscape upgrade, check that the window itself does not scroll on desktop.
- The same exception covers **printing**: Cloudscape ships no print styles for its shell, so an `@media print` rule hides the header, the navigation and the breadcrumb row (and anything marked `vw-no-print`). The receipt page switches to light mode while the print dialog is open.
- ⚠️ This depends on a Cloudscape internal class name. After every Cloudscape upgrade, check that the in-panel toggle is still hidden and that the toolbar toggle still opens and collapses the navigation.
- ⚠️ Cloudscape moves keyboard focus to the in-panel button when the navigation opens; with it hidden, focus stays on the toolbar toggle. Keyboard users can still reach everything.

---

## ADR-021: Orange as the default accent colour

**Context.** Cloudscape's accent is blue. The owner wants Sanchalix to read as orange by default, before any school sets its own brand colour.

**Decision.** Replace Cloudscape's `primary` reference palette (steps 50 to 1000) with an orange scale, using `generateThemeStylesheet` from `@cloudscape-design/components/theming` in `src/app/providers.tsx`. The stylesheet is generated once and rendered as a `<style>` during server rendering. No Cloudscape class is restyled and nothing is added to `global.css`.

**Consequences.**
- ✅ One palette changes every accent at once (buttons, links, focus rings, selection, tabs, navigation, form controls), in light and dark mode, with no per-component overrides.
- ✅ No blue flash on load, because the stylesheet is in the server-rendered HTML.
- The fill is a burnt orange (`#c2410c`), not a bright one: a bright orange such as `#f97316` gives only 2.8:1 under white button text. Steps 600 and 400 must stay at or above 4.5:1 ([11-accessibility.md](11-accessibility.md#contrast)).
- Status colours are not themed. The `info` palette stays blue, so info never looks like warning.
- ⚠️ Orange sits between Cloudscape's warning amber and error red. Status is always shown with `StatusIndicator` (icon + text), so it never depends on hue alone.
- ⚠️ When the CSP in [16-auth-and-security.md](16-auth-and-security.md) gains a `style-src` directive, this inline `<style>` needs the request nonce.
- School branding ([08-design-system.md](08-design-system.md#5-theming-school-branding)) will later override this default per school.

## ADR-022: A banner on the main pages

**Status.** Accepted by the project owner on 2026-10-10.

**Context.** The owner wants every main page of the app to open with a banner, with colour behind it, instead of a plain heading.

**Decision.** The app shell (`src/components/AppShell.tsx`) wraps any page whose URL is a side-navigation link in a Cloudscape `ContentLayout` with `headerVariant="high-contrast"`, `headerBackgroundStyle` and `disableOverlap`. The band runs edge to edge directly under the breadcrumb row, square at the top and rounded at the bottom. It shows its own title as the page's `h1` and a one-line description, both from `shell.banner.*`. The title is worded differently from the heading of the table under it ("Student directory" above "Students (120)"), so the two don't repeat each other. The dashboard's title is the welcome line. The band is one flat colour, the dark of the top header (`--vw-banner-colour` in `src/styles/global.css`, from a Cloudscape colour token), with no gradient. It is the same in light and dark mode. `ContentLayout` has no property for the band's corners, so one rule rounds the bottom of its background element with Cloudscape's container radius: an exception to [ADR-003](#adr-003-cloudscape-as-the-only-ui-library), like those in ADR-020.

**Consequences.**
- ✅ One place draws the banner, so a new navigation page gets it by adding its description string.
- The page's own heading on those pages is an `h2` (it keeps its counter, filters and buttons), or is removed where it only repeated the title. Forms, records and other pages that are not navigation links keep their plain `h1`.
- Banner pages get their side padding from `ContentLayout`, because the shell turns off `AppLayout`'s content padding for them.
- A banner can carry an illustration (`banner.image` on the navigation item). The dashboard and the 28 pages listed in `ILLUSTRATED` in the app layout have one, an SVG in `public/banners/` named after the module key; these are cropped copies of the owner's artwork in `public/dash_page_banner/`. Six of those pages (attendance report, fee discounts, fee reports, reports, outbox, settings) borrow a related page's picture through `SHARED_BANNER`; the platform console pages carry their own `image` (the schools page borrows `academics`). It is a decorative CSS background standing on the band's bottom edge at the right; that banner is taller (140px of title area) and the picture fills the band from top edge to bottom edge.
- Behind the picture a soft light in the accent colour rises from the band's bottom edge, brightest at the bottom and fading out before the title.
- Below 1000px wide the picture is left out and the band is plain.
- The banner is hidden when a page is printed.
- ⚠️ The corner rule depends on Cloudscape's internal `awsui_background_` class name. Check the corners after every Cloudscape upgrade.
- White text sits on the header's dark colour, the same pairing Cloudscape uses in the top navigation.

## ADR-024: Three libraries for PDF, QR codes and Excel files

**Status.** Accepted by the project owner on 2026-10-13.

**Context.** The MVP needs a receipt as a PDF with a QR code to verify it, and exports as Excel workbooks. None of the three formats can be written sensibly by hand, and the rule is to add a dependency only when the platform or a few lines will not do.

**Decision.** `pdfkit` draws the receipt, `qrcode` makes the QR image, and `write-excel-file` writes workbooks. All three run on the server only. `pdfkit` is listed in `serverExternalPackages` because it reads its font files from its own folder at run time.

**Consequences.**
- ✅ `write-excel-file` was chosen over `exceljs`, which is far larger and pulls in a `uuid` version with an open advisory. `npm audit` reports nothing for the three.
- `pdfkit`'s built-in fonts cover Latin text only, with no rupee sign and no Devanagari, so the receipt embeds Mukta (Regular and Bold, SIL Open Font License, in `assets/fonts` with its licence). It is read from disk when a PDF is drawn; `outputFileTracingIncludes` in `next.config.ts` makes the files travel with the receipt route when deployed.
- PDFs and workbooks are built inside the request, like the CSV exports. Report cards for a whole section are one file drawn on request too (amended 2026-11-27): each card is one page drawn from its frozen snapshot, and a section of 60 takes well under a second, so no queue or stored copy is needed.

## ADR-023: Scheduled jobs through one route, not a worker

**Status.** Accepted for the MVP on 2026-10-13. Replaces the separate worker process in [13-architecture.md](13-architecture.md) until a job needs more than a request can give.

**Context.** Some work has to happen on a timer, not when someone clicks: marking invoices overdue and adding the late fee each day, publishing announcements on their date, sending texts held through quiet hours, and checking Razorpay for payments whose webhook never arrived. The architecture plans a queue with a worker process. Nothing built so far needs one, and a worker is another thing to deploy, monitor and keep alive.

**Decision.** One route, `GET /api/cron/tick`, runs every scheduled job for every school. A timer outside the app calls it with `Authorization: Bearer $CRON_SECRET`: the host's cron, a system scheduler or an uptime pinger. Each job is written so that running it twice does nothing the second time, and so that a missed run is made up by the next.

**Consequences.**
- ✅ Nothing extra to deploy. The jobs are ordinary functions with ordinary tests.
- ✅ A job never depends on the timer being exact, because each one decides for itself what is due.
- The route is as slow as its slowest job and runs schools one after another. A school that fails is logged and skipped, and tried again on the next run.
- ⚠️ Until a timer is pointed at the route, nothing scheduled happens: invoices are not marked overdue and no late fee is added. `CRON_SECRET` must be set, and the route answers `503` without it.
- ⚠️ Move to a queue and worker when a run nears the host's request time limit, or when a job (bulk PDFs, large exports) is too heavy for a request.

## ADR-025: Files on S3 through the AWS SDK

**Status.** Accepted by the project owner on 2026-10-21.

**Context.** Uploaded files (student and staff documents, homework and announcement attachments) lived on the server's disk, which loses them on a redeploy and can't be shared between instances. The owner will use AWS S3.

**Decision.** `@aws-sdk/client-s3` is added. `putFile`, `getFile` and `removeFile` use the bucket in `S3_BUCKET_DOCUMENTS` with the same keys the disk used, with server-side encryption. With no bucket they use the disk in development and refuse in production. The SDK finds its region and credentials in the environment or the host's IAM role.

**Consequences.**
- ✅ One place stores files; no caller changed.
- ✅ The bucket can have versioning, a lifecycle rule and replication, as [20-devops-and-deployment.md](20-devops-and-deployment.md) describes.
- Files are served by the app after its own permission check, not by a public or pre-signed bucket address, so every read is audited where it needs to be. Large files stream through the server; move to pre-signed addresses if that becomes slow.
- ⚠️ The bucket must exist, block public access, and the app's role needs object read, write and delete.

## ADR-026: The platform console lives in the same app

**Status.** Accepted for the MVP on 2026-10-21.

**Context.** Schools could only be created by the seed script. Platform staff need to set a school up, switch it on, pause it and give its admin a new password, without a developer.

**Decision.** Platform staff (`super_admin`) use the same Next.js app under `/console`, with a session that has no school. They get their own context (`getPlatformContext`, `requirePlatform`) and their own audit collection (`platformAuditLogs`), so no school query ever runs without a `schoolId` and a school's audit log never shows platform activity. The few cross-school counts (students, staff) read the collections directly and say so.

**Consequences.**
- ✅ Nothing extra to deploy, and the same shell, components and tests apply.
- ✅ The tenant plugin keeps its rule: ordinary code still can't query without a school.
- Not built yet: platform users, platform notices, backups, settings, "view as" and break-glass access (v1).
- ⚠️ The first platform admin is created from the command line (`npm run superadmin`).

## ADR-027: One `DataTable` for every list

**Status.** Accepted for the MVP on 2026-11-03.

**Context.** Forty files built their own table. Some had search, some had paging, a few had both and preferences, and none matched: search on the server-paged lists only looked at the rows already on screen, and the preferences held only the page size.

**Decision.** One component, `src/components/DataTable.tsx`, wraps Cloudscape `Table` and `Cards`, `TextFilter`, `Pagination` and `CollectionPreferences`. It runs in two modes. Server mode reads `cursor`, `pageSize` and `q` from the URL, and the service applies `q` through `textMatch` in `src/server/db/paginate.ts` so a search finds rows on every page. Client mode filters, sorts and pages an array already in the browser through `collection-hooks`. Page size, visible columns and wrap lines are remembered per table in `localStorage`. The shared query schema is `TableQuery` in `src/lib/tableQuery.ts`.

**Consequences.**
- ✅ Every list searches, pages and remembers its columns the same way.
- ✅ A new list is a column array and a few props.
- `PropertyFilter` is not used: no list has more than one filterable property besides search, so `TextFilter` plus one control is enough. Revisit if a list needs several.
- ⚠️ Search on the server is a case-insensitive substring match, which does not use an index. Move to a text index if a school's lists grow past tens of thousands of rows.

## ADR-028: A rich text editor for the blog, built on TipTap

**Status.** Accepted for the MVP on 2026-11-04, at the project owner's request.

**Context.** The blog post was plain text where `## ` opened a section. The owner wants a real editing page: formatting, links, tables, pictures, a cover image, tags and SEO fields. Cloudscape has no rich text editor, which is the missing pattern that `CLAUDE.md` says needs an ADR.

**Decision.** `@tiptap/react` with the StarterKit, image, table and text-align extensions edits the post. TipTap is headless, so it brings no styling or UI of its own: the toolbar is a Cloudscape `ButtonGroup` and `Select` with Reicon icons, the link dialog is a Cloudscape `Modal`, and the only custom CSS is `.vw-editor` and `.vw-prose` in `global.css`, built from design tokens. `sanitize-html` cleans the HTML on the server before it is stored, because the editor's output crosses a trust boundary and is shown on the public site. Pictures are stored through the existing file store under `blog/` and served from a public route with random names.

**Consequences.**
- ✅ Authors format, link, add tables and pictures without markup.
- ✅ Nothing the browser sends is trusted: scripts, event handlers, foreign pictures and non-web links are removed on save.
- The post is stored as HTML, not as sections; older posts are converted on read and replaced on their next save.
- ⚠️ Pictures that a post stops using stay in storage. Add a clean-up job if that grows.
- ⚠️ The editor's HTML is shown on the public page with `dangerouslySetInnerHTML`; it is safe only because every write goes through `PostInput`.

## ADR-029: First-login setup wizard for the school admin

**Status.** Accepted for the MVP on 2026-11-10, at the project owner's request.

**Context.** A new school starts with an academic year and nothing else. The design system row for onboarding named a `TutorialPanel` in a drawer, which explains but does not collect data.

**Decision.** A Cloudscape `Wizard` in a `Modal` on the school admin dashboard collects the profile, academic year and terms, classes and sections, and subjects, by calling the existing actions. Finishing sets `School.settings.onboardingCompletedAt`. `School.status` stays the platform's lifecycle flag and is not reused. Closing the modal is allowed and leaves a dashboard banner. The wizard does not create fee structures, because the school admin lacks `fees.structure.update`.

**Consequences.**
- ✅ A new school reaches a usable state in one sitting, and can stop and resume.
- Schools created before this change show the wizard once until the admin finishes or it is completed for them.
- ⚠️ Board and contact details are not edited in the wizard: the board is set by the platform at creation and the school has no contact field yet.

**Amendment, 2026-11-30 (layout).** At the owner's request the modal is a two-panel layout instead of the Cloudscape `Wizard`: a rail on the left in the Sanchalix accent gradient, the same in both modes (logo, title, numbered steps, each a button once reached, and the step's illustration at its foot), and on the right the step heading, a scrolling body, and a footer with Finish later, Back and the one primary action. Cloudscape has no wizard with a full-height side rail, so the rail is custom CSS in `global.css`; the `Modal` header is hidden but still names the dialog. Focus moves to the step heading on each step change. On a phone the step list collapses and a step count sits above the heading.

## ADR-030: A public website for every school, from predesigned templates

**Status.** Accepted for the MVP on 2026-11-18, at the project owner's request.

**Context.** Schools need a public website (about, notices, events, staff, gallery, online admission) and most have no designer. Sanchalix already holds the live data such a site shows. Cloudscape is an application UI kit and cannot give each school its own look, which is the missing pattern that `CLAUDE.md` says needs an ADR.

**Decision.**
- Each school gets `{slug}.sanchalix.app` (`School.slug`, set from the school code at creation). A verified custom domain follows in v2.
- Templates are code, not data: one layout (see the amendments) of one set of section components. A school stores only a colour from six that keep white text readable, which sections are on, and their content. There is no page builder and no custom HTML. Section order is fixed and fonts are not chosen yet.
- The public templates are the one place Cloudscape is not used. They are plain React components in `src/features/website/`, styled by one `website.css` built from design tokens. The screens where staff edit the website stay Cloudscape.
- The site carries its own small palette (`--vw-site-*`, light and dark) because Cloudscape defines its design tokens only inside its own components, so a page that draws none has none of them. The school's colour is used as a background behind white text, and as text or outline only after being lightened in dark mode.
- Teachers on the site are picked on the website editor (`Website.staffIds`, active teaching staff only, name and designation only) rather than flagged on each staff record, and events and announcements carry an `isPublic` flag. The admission form posts to a public route handler, not a Server Action, because the rule that every action starts with `requirePermission` can't apply to a family with no account; the route is limited by address and school, needs consent and traps bots, and what it writes is an enquiry.
- Public pages read only through a public service that returns hand-built objects containing only fields on a whitelist, and only records marked `isPublic`. No session exists there, so `schoolId` is resolved from the host and passed explicitly.

**Consequences.**
- ✅ A school has a site in minutes and it stays current without double entry.
- ✅ Limited choices keep every site fast, accessible and safe.
- ⚠️ The public service is the trust boundary for children's and staff data and needs a test for every field it returns.
- ⚠️ Schools created before this change have no slug until the platform or the school sets one.
- Own domains are built behind `SITE_CUSTOM_DOMAINS`: the school adds a CNAME and a TXT record, and the app serves the domain only once the TXT record matches. DNS for the platform's side and certificates on demand are the host's job, not the app's.


**Amendment: a site of pages, not a single page.** Each section is its own page with its own URL, so the site reads and ranks like a real school website. The home page only samples the sections. The three layouts first built were later cut to one (below). Fonts are Source Serif 4 and Public Sans through `next/font`, which self-hosts them.


**Amendment: one template.** Three layouts (Classic, Modern, Minimal) were more choice than a school needs and tripled what had to be checked. There is now a single template: a contact bar, a sticky header and menu bar, a full-width photo hero (the school's colour when it has no photo), a facts strip, the newest notice, a short sample of each section, an admissions invitation and a footer, with every section on a page of its own. The school picks a colour and which sections to show and in what order. The `template` field is gone from the website record; old records keep it unread.


**Amendment: the website is built from Cloudscape.** The exception that let public templates use plain HTML is withdrawn. A school's site now uses the platform's own components and theme (TopNavigation, ContentLayout, Container, ColumnLayout, Alert, Form and the rest) and the same header, footer, dark mode toggle and orange accent as the marketing pages, so it looks like part of Sanchalix. A school no longer picks a colour; its identity is its name, logo, words and photographs. About 150 lines of hand-written site CSS were removed; what remains in `global.css` is a picture-fills-its-frame rule and a line-break rule. A school colour could return later through Cloudscape's runtime theming.

## ADR-031: A React Native Android app instead of the PWA

**Status.** Accepted on 2026-11-27, at the project owner's request. Supersedes ADR-014.

**Context.** Parents, students and teachers are mostly on Android. The owner wants a native app from the Play Store rather than an installable web app, for reliable push notifications, background offline sync for attendance, and camera capture for homework.

**Decision.**
- One Android app built with the **React Native CLI** (TypeScript, no Expo), in `mobile/` of this repository. iOS is not in scope.
- The app is for **parent, student and teacher**. Office roles (school admin, principal, accountant and the rest) stay on the web.
- The UI uses **React Native Paper** (Material Design 3) with the Sanchalix orange accent and light and dark themes. Cloudscape is web-only, so `CLAUDE.md` rule 2 does not apply inside `mobile/`. Icons still use Reicon glyphs.
- The app talks to the server through REST Route Handlers under `/api/v1/mobile/…` with a bearer token stored in the Android Keystore. Every handler resolves the session, calls the same permission check and Zod schema, and uses the same module services as the Server Actions. `schoolId` still comes from the session, never from the request.
- Push goes through Firebase Cloud Messaging. Offline attendance is queued on the device with idempotency keys and replayed when back online.
- The PWA work (Serwist, web push, the IndexedDB queue) is not built.

**Consequences.**
- ✅ Native push, camera and background sync on the platform most families use.
- ⚠️ Two clients to keep in step: every mobile feature needs a REST route next to its Server Action, sharing one service.
- ⚠️ Releases go through Play Store review, and old app versions stay installed, so the mobile API is versioned and changes are additive.
- ❌ Rejected: **Expo** (the owner chose the CLI); **a PWA** (ADR-014, now superseded); **iOS in v1** (most families are on Android).

**Amendment, 2026-11-27 (first build).** The bearer token is the same `sessions` record a cookie holds, read by `readSession` after the cookie, so existing routes (homework upload, file downloads, report-card PDFs) serve the app unchanged; mobile-only routes call the existing Server Actions where one exists. Libraries in `mobile/`: React Navigation (native stack and bottom tabs), React Native Paper, `react-native-svg` (Reicon glyphs generated from the web map, see [09-iconography.md](09-iconography.md)), `react-native-keychain` (the token in the Android Keystore), `react-native-image-picker` (camera and gallery, photos shrunk to 2000 px at 70% quality on the phone) and `react-native-blob-util` (downloads a file with the token and opens it in the phone's viewer, since a viewer can't send the header). Strings live in `mobile/src/strings.ts`, English only (ADR-018). **Amendment, 2026-11-27 (push and offline attendance).** Push goes through FCM from the server with the HTTP v1 API and a service-account JWT signed with Node's `crypto`, so the server needs no Firebase SDK; a hook on the `notifications` model pushes every notification as it is written, and the scheduled run sweeps up what quiet hours held back ([21-notifications-and-integrations.md](21-notifications-and-integrations.md#android-push-fcm-built-2026-11-27-adr-031)). The app uses React Native Firebase (messaging), applied in Gradle only when `android/app/google-services.json` exists, so the app builds and runs without push until the school's Firebase project is set up. Attendance taken offline is queued in AsyncStorage with its idempotency key and sent when the app returns online; the queue and cached sheets are cleared on sign-out. An npm override pins `@grpc/grpc-js` to a patched version for an advisory in the Firebase web SDK that React Native Firebase depends on (not used on Android).

## ADR-032: View as and emergency access for platform support

**Status.** Accepted on 2026-11-30.

**Context.** Support needs to see what a school sees to answer "why does my screen show this?", without a password from the school and without being able to change anything. Rarely, a problem needs a child's or a staff member's record (Docs/02, Docs/16).

**Decision.**
- **View as** puts the chosen school and role (school admin, principal or accountant) on the super admin's own session for 30 minutes. Teachers, parents and students are tied to one person, so they are not offered.
- **Read-only by construction:** one function, `allowed(ctx, permission)`, decides every check on pages, actions and routes. Under View as only `*.read` permissions pass.
- **Personal data needs emergency access** (break-glass): the reads of students, admissions, documents, staff, payroll, users, invoices and payments pass only when break-glass was chosen. Break-glass lasts 60 minutes and notifies the school's admins at once.
- Both need a reason (10+ characters) and are logged in the platform audit log and the school's own audit log, at start and at end.

**Consequences.**
- ✅ No shared passwords and no change to the school's users; nothing can be written while viewing.
- ⚠️ Buttons for changes may still show; pressing one answers that View as is read-only. Hiding them screen by screen can follow.
- ⚠️ Every permission check must use `allowed`, not `can(ctx.role, …)`; `can` stays for role-only questions (navigation of a role, who to notify).
