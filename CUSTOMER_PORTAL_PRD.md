# PRD: Customer Storefront & Order Portal for Dark Storage WMS

**Project:** Dark Storage Shelf & Allocator Platform  
**Repository:** `D:\mini project final`  
**Document type:** Incremental feature PRD for the existing pnpm monorepo  
**Implementer:** Gemini Flash in Antigravity; limited-context, phase-by-phase workflow  
**Priority:** Customer ordering and stock-request flow must be reliable before visual polish

---

# PART A — READ THIS FIRST

## A1. Objective

Add a **separate customer-facing shopping portal** where ordinary people can:

1. Create an account with Google or with their own email/user ID and password.
2. Sign in and browse products that are currently available for sale from the warehouse.
3. Add available products to a cart and place an order.
4. View their own orders and current fulfilment status.
5. Request an item that is currently unavailable, or suggest a product that is not yet in the published catalogue.
6. Track whether a restock request is being reviewed, replenished from reserve stock, waiting for a supplier, restocked, or declined.

The existing Warehouse Management System (WMS) must continue to run the real warehouse process. Customer orders must enter the **existing WMS order, reservation, mission, picking, packing and dispatch workflow**. A customer request must never directly create stock or write inventory quantities.

## A2. Architecture decision — two separate experiences, one stock system

Build a separate React application, preferably `apps/customer-portal`, with its own public routes, customer login, navigation and shopping UI. Keep the existing `apps/web` as the staff WMS application.

Both applications use the existing Gateway and Engine 3 inventory database through authenticated APIs. There must be **one authoritative product and inventory system**: the existing warehouse database and stock ledger.

Do not create a second inventory database, copy stock quantities into a customer database, or maintain a separate stock counter for the portal.

Suggested local development ports (verify existing workspace conventions first):

- Staff WMS: keep its current port and URL.
- Customer portal: use a new unused port, suggested `5174`.
- Gateway and all engines: keep existing ports and routing.

Production may host the apps on separate origins, for example `wms.example.com` and `shop.example.com`. Configure exact allowed origins; do not use wildcard credentialed CORS.

## A3. Mandatory agent protocol

This PRD is deliberately split into small phases. **Do not read or implement the entire file in one session.**

At the start of every Antigravity session:

1. Read this Part A.
2. Read `PROGRESS_CUSTOMER_PORTAL.md` and `RECON_CUSTOMER_PORTAL.md`.
3. Find the first unfinished customer-portal task.
4. Read only the phase assigned to that session and the references it names.
5. Inspect the actual source files before editing them.
6. Make the smallest safe change, run that task's checks, then update the tracking files.
7. Stop at the end of that phase and report results. Do not continue automatically.

When a file is long, search for the relevant function and read only the needed line ranges. Do not paste or read the whole monorepo into the model context.

## A4. Non-negotiable rules

- This is an **incremental extension**, not a rewrite.
- Do not change or break completed WMS phases P0–P14.
- Do not edit any applied migration. Add a new migration using the next unused number discovered from the real repository.
- Do not change the four internal roles: `MANAGER`, `OPERATOR`, `PICKER`, `STAFF`.
- Do not add `CUSTOMER` to the internal `ROLES` enum or `ROLE_PERMISSIONS` map.
- Customer accounts and customer authentication must be separate from internal staff accounts and staff authentication.
- Never trust price, stock, order status, customer ID, permissions or totals supplied by the browser.
- Never write inventory quantities directly from a customer API. All physical stock movement must continue through `postLedger()` and existing warehouse services.
- Do not bypass reservations, Engine 1 coordination, Engine 2 allocation, idempotency, outbox, audit or state-machine rules.
- Every mutating endpoint must have authentication, validation, authorization, idempotency, audit and transaction handling appropriate to the existing codebase.
- Customer users may access only their own profile, addresses, orders and item requests.
- Do not return internal bin codes, shelf coordinates, total warehouse quantities, reserved quantities, other customers' orders, internal cost values or staff information to customers.
- Do not invent a successful payment. Online payment integration is outside this PRD unless a real payment provider is already configured and separately approved.
- Do not use mock APIs or hardcoded inventory to make the portal look functional.
- If a dependency or external credential is unavailable, document it as a blocker and implement a safe configuration boundary. Never fake successful Google authentication.

## A5. Priority order

**MUST:** Separate customer authentication, live product availability, reliable customer checkout into the WMS, customer-owned order history, out-of-stock demand requests, manager/operator processing, data privacy and tests.

**SHOULD:** Customer notifications, saved addresses, product categories, order cancellation before picking, request demand summaries.

**LATER:** Online payments, delivery partner tracking, coupons, reviews, subscriptions, advanced promotions and multi-warehouse support.

---

# PART B — EXISTING PROJECT FACTS TO VERIFY

The previous WMS PRD describes this baseline, but the implementer must verify the current repository rather than assume it is unchanged:

- pnpm monorepo with `services/gateway`, `services/engine1-scheduler`, `services/engine2-optimizer`, `services/engine3-inventory`, `apps/web` and `packages/shared`.
- Staff UI: React, Vite, React Router, TanStack Query, Zustand and custom CSS.
- Gateway: Express, existing staff JWT authentication and route middleware.
- Engine 1: scheduling, queue/locks and mission coordination.
- Engine 2: warehouse placement and routing optimization.
- Engine 3: inventory service and the authoritative SQLite `warehouse.db`.
- SQLite uses `better-sqlite3`, WAL and foreign-key enforcement.
- Existing core tables include `users`, `products`, `bins`, `inventory`, `orders`, `order_lines`, `reservations`, `missions`, `pick_stops`, `ledger_entries`, `location_balances`, `lots`, `purchase_orders`, `floor_tasks`, `pack_sessions`, `dispatch_slots`, `dispatch_handovers`, audit and outbox tables.
- Existing internal roles are `MANAGER`, `OPERATOR`, `PICKER`, `STAFF`.
- Existing order fulfilment already supports receiving, putaway, reservation, picking, packing and rider handover.

## B1. Customer portal recon must establish

Record exact file paths and findings in `RECON_CUSTOMER_PORTAL.md`:

1. Current migration runner and next unused migration number.
2. Current `orders`, `order_lines`, `products`, `reservations`, `missions`, `users`, `audit_log`, `outbox_events` and ledger schemas. Read the exact migrations; do not infer columns.
3. Existing `POST /api/orders` implementation and the shared service it calls.
4. How orders get reserved, missions are created, Engine 1 is called and Engine 2 routing is invoked.
5. Whether order creation spans services and how its failure/retry behavior works.
6. Existing product name, SKU, barcode, category, active flag, price and image fields. Identify whether `price_paise` is a stock-valuation/cost field; do not assume it is a retail selling price.
7. Existing inventory availability view and whether it excludes reservations, frozen bins, quarantined stock and ineligible expiry lots.
8. Existing authentication/session, password hashing, cookie, CSRF and rate-limit middleware.
9. Existing WebSocket or notification infrastructure and whether it can safely scope messages to one customer.
10. Existing email/SMS provider integration, if any. Do not assume one exists.
11. Existing staff routes and sidebar locations for Manager product catalogue, order management, purchase orders and replenishment.
12. Actual install, build, test, typecheck, migration, start and smoke-test commands.

If any fact cannot be verified, write `UNKNOWN` with the exact files/commands inspected. Do not invent a current endpoint or database column.

---

# PART C — PRODUCT AND BUSINESS RULES

## C1. Two account domains

There are two different kinds of accounts:

**Internal staff accounts:** remain in the existing `users` table and use only the four existing roles. Their current login and permissions must remain unchanged.

**Customer accounts:** live in new customer-specific tables and use customer-only authentication middleware. A customer is not a staff role and must never be able to call staff-only APIs by changing a role field or editing browser state.

The Gateway must distinguish the authenticated principal type, for example `staff` versus `customer`. Customer tokens/sessions must not satisfy staff `authMiddleware` or `requirePerm()`. Staff tokens must not satisfy customer ownership checks.

## C2. Product visibility and availability

The main shopping catalogue shows only products that satisfy all of these conditions:

- Product is active and explicitly published to the customer storefront.
- A customer-facing retail price has been set and is valid.
- Eligible available-to-promise stock is greater than zero.
- Stock is in a valid sellable bin, not frozen, damaged, quarantined or otherwise blocked.
- Reservations are subtracted from available stock.
- Expiry rules exclude lots that are not eligible for customer fulfilment.

The portal shows a simple label such as **In stock**. Do not expose warehouse bin locations, internal quantities, reserved quantities, cost price or other customers' reservations. The checkout API is the final authority on quantity.

The normal catalogue must not be filled with unavailable products. Provide a separate **Request an unavailable item** page/search that can find an existing but currently unavailable published product without showing its internal stock quantity. It can also accept a new-product suggestion for Manager review.

## C3. Retail price is not automatically inventory cost

Do not expose `products.price_paise` as the customer price unless RECON proves that this field is explicitly the retail selling price. If it is used for valuation/costing, add a separate customer retail price field in a storefront product table, such as `retail_price_paise`.

The server calculates every line price and order total from the database at checkout. The browser may display prices but cannot set them.

## C4. Customer order lifecycle

Customer checkout must create a real order in the existing WMS order system. Reuse the existing order creation/reservation/missions service wherever possible; do not create a parallel customer-only fulfilment engine.

The customer-facing order history is a safe projection of the existing WMS order state. Suggested customer labels:

| WMS state | Customer-facing label |
|---|---|
| RESERVED / ASSIGNED | Order placed |
| PICKING | Being prepared |
| PICKED | Items picked |
| PACKING | Packing |
| PACKED | Ready for dispatch |
| DISPATCHED | Handed to delivery rider |
| CANCELLED | Cancelled |

Map the exact real statuses discovered in RECON. Never invent a transition or update the core WMS status directly from the portal.

## C5. Checkout consistency

At checkout the backend must re-read the current product, retail price and available stock. A stale cart must not oversell stock.

The system must reserve all requested quantities using the existing reservation/order-creation flow. The default is **all-or-nothing checkout**: if any line cannot be reserved, do not leave a partial order or partial reservation. Return a clear availability error so the customer can edit the cart or submit an item request.

Use the existing idempotency middleware/header discovered in RECON. Reusing the same idempotency key after a network retry must return the original order result, not create a second order.

If order creation uses Engine 1/Engine 2 across services, use the existing reliable orchestration or an outbox/saga pattern. Never report “Order placed” until a durable order record and the required reservation/mission-queue state are safely accepted. If a dependency is temporarily unavailable, keep a recoverable pending state or roll back; do not leave orphan reservations, duplicate missions or an order that appears confirmed but cannot be fulfilled.

## C6. Customer item request lifecycle

An out-of-stock request is a **demand signal**, not stock and not an order. It must never increase inventory or automatically promise a restock date.

Suggested statuses:

`SUBMITTED → UNDER_REVIEW → APPROVED → REPLENISHMENT_QUEUED / WAITING_FOR_SUPPLY → RESTOCKED → CLOSED`

A Manager may also set `REJECTED` with a reason. Map or simplify statuses to existing code conventions where possible and document the decision.

When approved, the Manager chooses one of these paths:

1. **Reserve-to-pick-face replenishment:** if stock already exists in a reserve bin, use the existing P9 replenishment/floor-task mechanism. Operator executes the physical move using the existing scan flow and `postLedger()`.
2. **Supplier purchase:** if no usable stock exists, Manager creates or links a real Purchase Order through the existing PO flow. Operator receives the goods through the existing receiving, QC, lot, expiry and putaway workflow.
3. **New product suggestion:** Manager reviews it and creates/publishes the SKU using the existing product-management flow. Do not silently invent SKUs or products.

The customer request becomes `RESTOCKED` only after the authoritative sellable availability query confirms eligible stock is available. A PO being created or goods being staged is not the same as stock being available for sale.

---

# PART D — DATA MODEL AND SECURITY REQUIREMENTS

The following is a logical design. During implementation, adapt names and types to existing migration conventions. Create only fields/tables that do not already exist.

## D1. Suggested new tables

### `customer_accounts`

- `id` (primary key, use existing ID convention)
- `display_name`
- `email_normalized` (unique)
- `phone` (nullable until collected/verified if policy permits)
- `status` (`PENDING_VERIFICATION`, `ACTIVE`, `LOCKED`, `DISABLED`)
- `email_verified_at`
- `created_at`, `updated_at`, `last_login_at`

### `customer_auth_identities`

- `id`
- `customer_id` foreign key
- `provider` (`LOCAL`, `GOOGLE`)
- `provider_subject` (unique within provider; for Google use Google `sub`; for local use normalized login identifier)
- `password_hash` (only for LOCAL; null for GOOGLE)
- `created_at`, `last_used_at`

Allow a customer to link both sign-in methods to one account only through a secure account-link flow. Do not automatically merge two existing accounts solely because their email strings match.

### `customer_sessions` (or the repository's equivalent secure session store)

- `id`, `customer_id`
- hash of opaque session/refresh token (never store raw long-lived tokens)
- `created_at`, `expires_at`, `revoked_at`, `last_seen_at`
- optional device metadata with privacy limits

### `customer_addresses`

- `id`, `customer_id`, `label`, `recipient_name`, `phone`
- `address_line1`, `address_line2`, `city`, `state`, `postal_code`, `country`
- `delivery_instructions`, `is_default`, `created_at`, `updated_at`

### `storefront_product_details`

- `sku` foreign key to existing product
- `slug` unique
- `public_name`, `description`, `category`
- `image_url` (optional; validate trusted storage URLs)
- `retail_price_paise` (integer, non-negative)
- `is_published`, `sort_order`, `created_at`, `updated_at`

Keep stock in existing inventory/ledger tables. Do not add a customer stock quantity column.

### `customer_order_links`

- `customer_order_ref` (public, unguessable/reference-safe ID)
- `customer_id`
- `order_ref` unique foreign key to the existing WMS order
- immutable checkout price/line summary if the existing order lines do not already store a reliable price snapshot
- delivery address snapshot and delivery instructions snapshot, protected as customer PII
- `created_at`

This table links customer ownership to the existing WMS order. Do not store a second independently editable order status; derive the public status from the WMS order through a safe mapper.

### `customer_item_requests`

- `request_ref`, `customer_id`
- `sku` nullable for a new-product suggestion
- `requested_name` and `details` for a suggestion where SKU is null
- `requested_qty` positive integer
- `customer_note`
- `status`
- `reviewed_by` staff user ID, `reviewed_at`, `decision_note`
- `linked_po_ref`, `linked_floor_task_ref` nullable
- timestamps

### `customer_item_request_events`

Append-only status history: request reference, event/status, actor type and actor ID, safe note, timestamp. Do not put passwords, tokens, full addresses or unnecessary customer PII in audit/event payloads.

## D2. Security rules

- Use separate customer login, session cookies/tokens and middleware.
- Prefer an opaque, random customer session cookie: `HttpOnly`, `Secure` in production, appropriate `SameSite`, limited expiry, server-side revocation and rotation. Follow established secure patterns in the repository if stronger and already tested.
- Protect cookie-authenticated writes against CSRF. Validate Origin/Referer as appropriate and use the existing CSRF strategy or a secure token strategy.
- Enforce TLS/HTTPS in production.
- Validate every request on the server. Use parameterized SQL.
- Rate-limit signup, login, Google login, password reset, checkout and item requests by IP and account.
- Add brute-force protection and generic login/reset errors to avoid account enumeration.
- Hash local passwords using the existing proven password-hashing library from RECON; never store plaintext passwords. Do not silently downgrade password hashing.
- Passwords should be at least 12 characters, with sensible maximum length and no truncation.
- Never log passwords, Google ID tokens, cookies, session tokens or reset tokens.
- Customer ownership must be checked on every order, address and item-request read/update. Never trust a `customerId` from request JSON.
- All customer queries must be scoped by the authenticated customer ID in SQL/service logic.
- Staff permissions remain governed by `ROLE_PERMISSIONS`; do not give customer sessions any internal permission.
- Do not reveal warehouse inventory structure or other customers' information in error messages.

## D3. Google sign-in rules

Use the current **Google Identity Services** flow, not the deprecated legacy Google Sign-In library.

For sign-in only, request only the identity scopes/data needed (openid/profile/email). Send the Google credential/ID token to the backend over HTTPS. Backend must verify the token signature and claims using Google's supported library, including expected audience/client ID, issuer, expiry and a valid subject. Require `email_verified` before treating the Google email as verified. Use Google's stable `sub` claim as the provider identity key; do not use a browser-supplied Google user ID or unverified decoded token.

Protect the sign-in POST with the applicable Google CSRF token validation and your own session/CSRF protections. Create or locate a customer account using the verified identity. If that Google `sub` already exists, sign in to its linked account. If the email matches a pre-existing local account but the Google identity is not linked, require explicit secure linking after the user proves control of the existing account; do not silently merge accounts.

Keep OAuth client ID and allowed origins in environment/config. The client ID is not a secret, but no client secret or signing key may enter the frontend bundle. Never use the Google token as the app's own long-lived session; exchange it for the portal's own customer session.

Official references:
- Google Identity Services: https://developers.google.com/identity/gsi/web/guides/verify-google-id-token
- Backend authentication: https://developers.google.com/identity/sign-in/web/backend-auth
- OAuth web-server security/state: https://developers.google.com/identity/protocols/oauth2/web-server

## D4. Staff permissions for customer requests

Keep exactly four internal roles. Add the minimum new permission strings to the existing shared permission map, after checking naming conventions:

- `customerrequest:view`: MANAGER and OPERATOR can view operational request information.
- `customerrequest:review`: MANAGER can approve/reject and choose a restock path.
- `customerrequest:link_supply`: MANAGER can link an approved request to a PO or reserve replenishment task.
- `storefront:manage`: MANAGER can publish/unpublish products and maintain customer retail price and public descriptions.

OPERATOR may execute only the resulting physical receiving/putaway/replenishment work through existing permissions (`inbound:receive`, `putaway:execute`, `floortask:claim`, `relocate:execute`, etc.). Operator cannot approve purchase orders or change customer retail prices unless the existing business permission explicitly allows it.

PICKER and STAFF have no access to customer account data, customer item-request management or storefront pricing administration. They continue to perform only their existing floor duties.

If the exact names conflict with existing permissions, choose compatible names and record the final map in `DECISIONS_CUSTOMER_PORTAL.md`.

---

# PART E — API CONTRACTS

These are desired API responsibilities, not permission to duplicate an existing route. During CP0, map existing routes and reuse them where safe. Keep customer routes under a clear namespace such as `/api/customer/*` and public catalogue reads under `/api/storefront/*`.

## E1. Customer authentication

- `POST /api/customer/auth/register` — create local customer account; send verification if email verification is configured.
- `POST /api/customer/auth/login` — local email/user ID + password login.
- `POST /api/customer/auth/google` — verify Google credential on the backend, then create customer session.
- `POST /api/customer/auth/logout` — revoke current customer session.
- `GET /api/customer/auth/me` — return safe current customer profile and authentication methods.
- `POST /api/customer/auth/link/google` — optional explicit account linking after re-authentication.
- `POST /api/customer/auth/forgot-password` and `/reset-password` — implement only with a real email provider; store only hashed, single-use, expiring reset tokens.

Do not change existing staff login endpoints or staff session behavior.

## E2. Catalogue and addresses

- `GET /api/storefront/catalog?q=&category=&cursor=&limit=` — published, active, currently sellable items only. Return safe product details, retail price, image and `IN_STOCK` label; never return bin or exact internal stock details.
- `GET /api/storefront/products/:slug` — safe product details and current availability label.
- `GET /api/storefront/requestable-items?q=` — signed-in customer request search. Can include active products that are currently unavailable, but return only `UNAVAILABLE`, never exact stock quantity.
- `GET /api/customer/addresses`
- `POST /api/customer/addresses`
- `PUT /api/customer/addresses/:id`
- `DELETE /api/customer/addresses/:id`

Every address route must enforce customer ownership.

## E3. Checkout and orders

- `POST /api/customer/orders` — body includes item SKU/quantity pairs, selected address ID and delivery instructions. Do not accept unit price, total price, internal order status, reservation details, customer ID or mission details from the browser.
- `GET /api/customer/orders` — current customer's orders only.
- `GET /api/customer/orders/:customerOrderRef` — one owned order and safe public progress timeline.
- `POST /api/customer/orders/:customerOrderRef/cancel` — only when existing WMS business rules safely allow cancellation before picking. Reuse the existing cancellation service; do not write order status directly. If picking has started and the safe put-back flow is unavailable, reject or create a support request rather than strand stock.

Checkout backend steps:

1. Authenticate customer and validate address ownership/serviceability.
2. Validate every SKU is published and eligible for sale.
3. Load current retail prices from the database.
4. Recalculate the total on the server.
5. Recheck available-to-promise quantities and lot eligibility.
6. Use the same core order/reservation/mission creation service as existing WMS order creation.
7. Store a customer-order ownership link and immutable delivery/price snapshots.
8. Write audit, outbox and order events using the existing pattern.
9. Return the customer order reference and current safe status only after durable acceptance.

Do all possible database writes in the same transaction. For cross-service actions use a durable outbox/saga with retry and idempotency. A failed order must not leave partially reserved stock or duplicate missions.

## E4. Out-of-stock and new-item requests

- `POST /api/customer/item-requests` — request restock for an existing SKU; body includes SKU, requested quantity and optional note.
- `POST /api/customer/item-requests/suggest` — suggest an item not present in the customer catalogue; body includes name and description/specification, optional brand/category.
- `GET /api/customer/item-requests` — list this customer's own requests.
- `GET /api/customer/item-requests/:requestRef` — one owned request and status history.

Staff endpoints:

- `GET /api/internal/customer-item-requests?status=&sku=` — MANAGER/OPERATOR view subject to permission; return only data needed for fulfilment.
- `POST /api/internal/customer-item-requests/:ref/review` — MANAGER approve/reject with a reason and chosen path.
- `POST /api/internal/customer-item-requests/:ref/link-replenishment` — MANAGER links an existing reserve replenishment task or creates one using the established P9 service.
- `POST /api/internal/customer-item-requests/:ref/link-po` — MANAGER links a real Purchase Order created through existing PO workflow.
- `POST /api/internal/customer-item-requests/:ref/close` — close after stock is available or request is otherwise resolved.

If the current application already has a replenishment request or PO endpoint, call its shared service rather than creating a competing stock workflow.

## E5. Error behavior

Use the existing standard error body and codes where possible. Add only necessary codes, such as:

- `CUSTOMER_AUTH_REQUIRED` (401)
- `CUSTOMER_ACCOUNT_PENDING_VERIFICATION` (403)
- `CUSTOMER_ACCOUNT_DISABLED` (403)
- `EMAIL_ALREADY_REGISTERED` (409)
- `GOOGLE_TOKEN_INVALID` (401)
- `CUSTOMER_OWNERSHIP_FORBIDDEN` (403)
- `PRODUCT_NOT_SELLABLE` (409)
- `STOCK_UNAVAILABLE` (409)
- `ADDRESS_NOT_SERVICEABLE` (422)
- `ITEM_REQUEST_DUPLICATE` (409)

Use existing `VALIDATION_FAILED`, `IDEMPOTENCY_KEY_REQUIRED`, `FORBIDDEN`, `NOT_FOUND`, `VERSION_CONFLICT`, `INTERNAL_ERROR` when appropriate. Do not expose SQL errors, stack traces, internal stock data or provider tokens.

---

# PART F — CUSTOMER UI REQUIREMENTS

Create a separate responsive customer application under `apps/customer-portal` (or the appropriate workspace location discovered in CP0). Reuse safe shared types and existing design tokens where practical, but do not reuse the staff sidebar, staff role switcher or internal auth store.

## F1. Public pages

- Welcome / sign-in page.
- Create account page with Google sign-up and local email/user ID + password registration.
- Sign-in page with Google and local login.
- Email verification and password reset pages if configured.

## F2. Signed-in customer pages

**Shop / catalogue**
- Search and categories.
- Product card with image, name, short description, retail price and In Stock label.
- Add to Cart and quantity controls.
- Show only currently sellable products in the normal shopping view.

**Product details**
- Product information and price.
- Add to cart.
- If no longer available, disable checkout for that item and offer Request Restock.

**Cart and checkout**
- List items, quantities, server-confirmed prices and subtotal.
- Select/add delivery address.
- Confirm order.
- Handle changed stock/prices gracefully; show which items need attention and do not silently change quantities.
- Prevent duplicate checkout submissions.

**My Orders**
- Order reference, item summary, placed date, customer-facing status and safe timeline.
- Show only the current customer's orders.
- Display cancellation option only while cancellation is allowed by the WMS.

**Request an Item**
- Search unavailable existing items.
- Submit desired quantity and optional note.
- Suggest a new product if it is not listed.
- Display request status and timeline.

**Profile / Addresses**
- Edit personal display name and phone.
- Manage delivery addresses.
- Sign out and manage linked authentication methods.

## F3. Visual expectations

- Clean, trustworthy shopping experience; responsive for mobile and desktop.
- Keep customer pages visually separate from the industrial staff WMS interface.
- Use existing brand identity where appropriate.
- Include loading, empty, offline, validation and error states.
- Do not show fake ratings, fake discounts, fake stock counts or fake delivery estimates.
- Do not build payment screens that claim payment succeeded.

---

# PART G — STAFF WMS INTEGRATION

## G1. Manager experience

Add a **Customer Demand / Storefront** area to the existing Manager workspace:

- Customer restock request queue with request age, SKU/product, requested quantity, customer note and status.
- Approve or reject with reason.
- Choose reserve replenishment or supplier PO route.
- Link and track the resulting REPLENISH task or PO.
- Publish/unpublish products and maintain customer-facing descriptions, categories, images and retail selling prices.
- View customer-originated orders in the existing order list with a `CUSTOMER_PORTAL` channel indicator.

Manager can see customer contact/delivery information only where necessary and under existing order-view permission. Keep PII out of generic reports and audit payloads.

## G2. Operator experience

Add a **Customer Demand / Replenishment** queue to the Operator workspace:

- View approved requests that require physical work.
- Claim and execute existing REPLENISH floor tasks.
- Receive supplier stock through existing PO receiving, QC, lot/expiry and putaway flow.
- See task status and source request reference.
- Cannot change retail price or approve/reject customer requests unless explicitly permitted by the final permission map.

## G3. Picker and Staff

Do not add customer-account screens to Picker or Staff. Their existing missions, scan picking, packing and dispatch functions continue to process customer-originated WMS orders without exposing customer login data or unrestricted contact information.

## G4. End-to-end event path

The intended normal path is:

`Customer signs in → browses live sellable catalogue → checkout → existing WMS order created → stock reserved → Engine 1 mission coordination → Engine 2 pick route → Picker scans and picks → Staff packs → Staff dispatch handover → customer order timeline updates`.

The intended out-of-stock path is:

`Customer requests unavailable SKU → Manager reviews → reserve stock replenishment OR Manager creates/links PO → Operator moves/receives/puts away stock → sellable availability becomes positive → request marked RESTOCKED → customer sees update and can place a normal order`.

Do not automatically place a customer order when stock is replenished. The customer must return and explicitly checkout, unless a separate opt-in backorder feature is approved later.

---

# PART H — IMPLEMENTATION PHASES

Do not start the next phase until the current phase's checks pass. Run one phase per Antigravity session.

## CP0 — Recon and safe plan (MUST)

**Read:** Parts A–D and only CP0.

Tasks:
1. Verify the existing WMS is healthy and all completed P0–P14 work is present.
2. Inspect customer-relevant migrations, product fields, current order creation, reservations, engine coordination, auth, email, WebSocket and role permissions.
3. Record findings in `RECON_CUSTOMER_PORTAL.md`.
4. Back up `data/warehouse.db` and `data/scheduler.db` to a timestamped customer-portal backup directory; do not overwrite previous backups.
5. Create `PROGRESS_CUSTOMER_PORTAL.md` with CP0–CP6 task checkboxes, `BLOCKERS_CUSTOMER_PORTAL.md` and `DECISIONS_CUSTOMER_PORTAL.md`.
6. Write a short implementation map and list all files likely to change.
7. Do not modify application source code or applied migrations.

**CHECK:** baseline app starts, existing tests pass or their pre-existing failures are recorded, backups exist and RECON contains verified paths/commands/schema. Stop.

## CP1 — Customer identity and authentication (MUST)

**Read:** Part D, D1–D3 and only CP1.

Tasks:
1. Add the next unused migration for customer accounts, auth identities, sessions and verification/reset records as needed.
2. Implement separate customer auth endpoints and middleware.
3. Implement local registration and login with server-side password hashing and rate limiting.
4. Implement Google Identity Services backend token verification, CSRF validation and account creation/sign-in using verified Google `sub`.
5. Implement safe account linking only after re-authentication.
6. Add logout, session revocation and `/me`.
7. Add email verification and password reset only with a configured real email provider; production must not silently bypass verification.
8. Keep staff login, internal users and four-role permission map unchanged.

**CHECK:** local signup/login, invalid password, duplicate email, disabled/pending account, logout/revocation, Google token verification tests (using verified test fixtures/mocks at the unit boundary, plus a documented live credential check), CSRF, rate-limit and customer-vs-staff isolation tests pass. Stop.

## CP2 — Published product catalogue and customer addresses (MUST)

**Read:** Part C2–C3, D1, E2 and only CP2.

Tasks:
1. Add storefront product metadata with a separate retail price if required.
2. Add Manager-only product publish/unpublish and retail price maintenance, reusing existing product screens where sensible.
3. Implement catalogue queries using authoritative available-to-promise stock and sellability filters.
4. Implement product detail and unavailable-item search.
5. Implement customer-owned address CRUD and service-area validation from configuration.
6. Create the separate customer portal app shell, routing, auth UI, catalogue and product pages.

**CHECK:** normal catalogue returns only published products with sellable ATP > 0; frozen/quarantined/expired/reserved stock is excluded; retail price is never taken from cost unless verified; a customer cannot read unpublished products or another customer's addresses. Stop.

## CP3 — Customer checkout into the existing WMS (MUST)

**Read:** Part C4–C5, E3, G4 and only CP3.

Tasks:
1. Inspect and reuse the existing core order-creation and reservation service.
2. Add the customer-to-WMS order link and safe order snapshots.
3. Implement idempotent customer checkout with server-side price/availability revalidation.
4. Use existing Engine 1 coordination and Engine 2 routing path; do not create a separate mission generator.
5. Handle service failures with the existing reliable outbox/saga approach or a safe rollback.
6. Add customer order list, order details and public status timeline.
7. Show customer-originated orders in the existing Manager order list.
8. Keep customer PII out of Picker/Staff/operator DTOs unless a specific field is essential and permitted.

**CHECK:** one customer checkout creates exactly one WMS order, correct order lines, correct reservations, one valid mission/queue entry, one customer ownership link and audit/outbox history. Retry with same idempotency key does not duplicate. Two customers racing for last units cannot oversell. Failed allocation does not leave orphan stock reservations. Customer A cannot read Customer B's order. Stop.

## CP4 — Out-of-stock item requests and replenishment (MUST)

**Read:** Part C6, E4, D4 and only CP4.

Tasks:
1. Add item request and request event tables.
2. Implement customer restock request and new-product suggestion endpoints.
3. Add duplicate/rate limits and prevent requests with invalid quantities or arbitrary unapproved SKUs.
4. Add Manager request review, approve/reject and reason flow.
5. Link approved requests to existing reserve-to-pick-face replenishment tasks or an existing Purchase Order.
6. Let Operator claim and execute real replenishment/receiving/putaway through existing WMS actions.
7. Update request to RESTOCKED only after actual eligible stock becomes sellable.
8. Add customer request list/details and status timeline.
9. Add Manager demand queue and Operator approved replenishment queue.

**CHECK:** a request never changes inventory; reserve-bin replenishment moves stock only through `postLedger()`; PO route increases sellable stock only after receipt/QC/putaway; request status changes are audited; customer sees only their own requests. Stop.

## CP5 — Complete customer portal UX and notifications (SHOULD)

**Read:** Part F and G.

Tasks:
1. Complete responsive shop, cart, checkout, order history, request history and profile pages.
2. Add in-app updates using existing WebSocket only if customer-scoped authorization can be enforced; otherwise use safe polling with sensible intervals.
3. Add clear stock-changed, order-failed, request-approved and restocked messages.
4. Add accessible loading, empty and error states.
5. Do not add unconfigured email/SMS providers or fake notifications.

**CHECK:** browser test across signup, login, browse, cart, checkout, order tracking, unavailable request and restock status. Customer session cannot subscribe to another customer's messages. Stop.

## CP6 — Security, end-to-end tests and release (MUST)

**Read:** Parts D–G and only CP6.

Tasks:
1. Add end-to-end customer journey tests and cross-role authorization tests.
2. Test account isolation, session expiry, CSRF, rate limits, price tampering, stock race, checkout retry, duplicate requests and service failures.
3. Test the complete customer order through the existing warehouse flow to DISPATCHED.
4. Test the out-of-stock request through Manager approval and Operator replenishment/PO receiving to RESTOCKED.
5. Confirm audit chain and ledger reconciliation still pass.
6. Add environment examples and deployment instructions for Google OAuth, customer app origin, email provider (if used), session secrets and service-area config. No real secrets in source control.
7. Update root scripts/workspace configuration only as required to build/start/test the new app.
8. Document customer data retention, account disablement and backup/restore assumptions.
9. Update all customer-portal tracking files and `DEMO_CUSTOMER_PORTAL.md`.

**CHECK:** all existing WMS tests and new portal tests pass; all services plus both frontends build and start; customer checkout creates a normal WMS order; customer order is picked, packed and dispatched; out-of-stock request is replenished using real stock movement; audit verifies and ledger reconcile returns success. Stop.

---

# PART I — ACCEPTANCE TESTS (MUST PASS)

## I1. Customer authentication

- Local customer can register, verify and sign in.
- Customer can sign in with Google using a server-verified ID token.
- Invalid, expired, wrong-audience or unverified Google identity is rejected.
- Existing local account is not silently merged with a Google identity.
- Customer logout revokes the session.
- Customer session cannot call internal Manager, Operator, Picker or Staff endpoints.
- Staff session cannot access customer-owned endpoints as a customer.

## I2. Catalogue

- Only published active products with eligible available-to-promise stock are shown in the shop list.
- Stock in QUAR, LOST, frozen, blocked or damaged bins is not sellable.
- Reserved stock is not double counted.
- Expiry-ineligible stock is excluded.
- Customer never sees bin code, shelf, exact warehouse stock or internal cost.
- Retail price is sourced from database and cannot be changed by the browser.

## I3. Checkout and WMS link

- Valid customer checkout produces one core WMS order with correct items and reserved quantities.
- Order appears on the existing Manager order-management screen as customer-originated.
- Mission appears through the existing scheduling/claim flow.
- Same idempotency key cannot create duplicate orders.
- A stock race cannot oversell the last units.
- One unavailable line causes the all-or-nothing checkout to fail without partial order/reservation.
- Customer can view only their own orders and safe status timeline.
- Picker and Staff DTOs do not reveal customer address, phone, price or unrelated customer details.

## I4. Out-of-stock request

- Customer can request restock for an existing unavailable SKU.
- Customer can suggest an unknown item for Manager review.
- Submitting a request does not create inventory or a WMS customer order.
- Manager can approve/reject and choose reserve replenishment or supplier PO.
- Operator executes only the physical work through existing floor tasks, receiving and putaway.
- Request becomes RESTOCKED only when eligible sellable stock is actually available.
- Customer A cannot view Customer B's request.

## I5. Existing WMS regression

- Four staff roles continue to log in and use their permitted workspaces.
- Existing inbound, putaway, allocation, mission, picking, packing, dispatch and exception flows still work.
- Existing audit verification remains valid.
- Existing ledger reconciliation remains valid.
- No old migration is edited and no duplicate inventory source is introduced.

---

# PART J — TRACKING FILE TEMPLATES

Create these in repo root during CP0.

## `PROGRESS_CUSTOMER_PORTAL.md`

Checklist all tasks:

- [ ] CP0-T1 Repository and schema recon
- [ ] CP0-T2 Baseline and backups
- [ ] CP0-T3 Customer portal plan and tracking files
- [ ] CP1-T1 Customer schema and migration
- [ ] CP1-T2 Local registration/login/session
- [ ] CP1-T3 Google sign-in verification
- [ ] CP1-T4 Auth security and isolation tests
- [ ] CP2-T1 Storefront metadata and retail price
- [ ] CP2-T2 Sellable catalogue and product APIs
- [ ] CP2-T3 Customer addresses and service area
- [ ] CP2-T4 Customer portal app shell and catalogue UI
- [ ] CP3-T1 Reuse core WMS order creation service
- [ ] CP3-T2 Customer checkout, pricing, reservation and idempotency
- [ ] CP3-T3 Customer order link/history/status APIs
- [ ] CP3-T4 WMS Manager order visibility and checkout tests
- [ ] CP4-T1 Customer item request schema/APIs
- [ ] CP4-T2 Manager review and request workflow
- [ ] CP4-T3 Reserve replenishment / PO linking
- [ ] CP4-T4 Operator execution and restock confirmation
- [ ] CP4-T5 Customer request UI and tests
- [ ] CP5-T1 Complete responsive customer UX
- [ ] CP5-T2 Customer notifications or safe polling
- [ ] CP6-T1 Security and full end-to-end tests
- [ ] CP6-T2 Build, regression, audit and ledger verification
- [ ] CP6-T3 Deployment docs and demo script

Only tick a task after its check passes.

---

# PART K — FIRST ANTIGRAVITY PROMPT

Save this file at:

`D:\mini project final\CUSTOMER_PORTAL_PRD.md`

Then paste this prompt into Gemini Flash:

> Work in the existing repository `D:\mini project final`. Read Part A and Part B of `CUSTOMER_PORTAL_PRD.md`, then execute **CP0 only** from Part H. Inspect the real codebase, current migrations, order creation/reservation flow, authentication and workspace scripts. Create `PROGRESS_CUSTOMER_PORTAL.md`, `RECON_CUSTOMER_PORTAL.md`, `BLOCKERS_CUSTOMER_PORTAL.md` and `DECISIONS_CUSTOMER_PORTAL.md`. Back up both SQLite databases. Do not edit application source code or applied migrations in CP0. Do not start CP1. Run the existing baseline checks and report verified findings, exact files/commands, backup paths and blockers. Stop after CP0.

After CP0, use one fresh prompt/session per CP1–CP6. Never ask Gemini to implement all phases at once.

---

# PART L — FINAL PRODUCT PRINCIPLE

The customer portal is a new way to create demand, not a new warehouse system.

- Customers see sellable products, place orders and request unavailable items.
- Managers control product publication, retail prices, request approval and supplier purchasing.
- Operators receive goods, put them away and execute physical replenishment tasks.
- Pickers pick orders using the existing mission and barcode workflow.
- Staff pack orders and hand them to the delivery rider.
- The existing WMS database, reservations and append-only ledger remain the single source of truth.

A customer order is successful only when it is safely accepted by the existing WMS order workflow. A restock request is complete only when real eligible stock becomes available. Never simulate either outcome.
