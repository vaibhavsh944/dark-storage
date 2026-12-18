# BLOCKERS_CUSTOMER_PORTAL.md – Customer Portal Known Issues & Blockers

**Project:** Dark Storage Customer Storefront & Order Portal  
**Date of Inspection:** 2026-11-23  
**Status:** No active blockers preventing CP1–CP6 implementation.  

---

## 1. External Email/SMS Provider Not Configured
- **Severity:** Informational / Configuration Boundary
- **Description:** No email or SMS delivery service (SendGrid, Mailgun, AWS SES, Twilio) is configured in the current repository.
- **Mitigation & Decision:**
  - Follow PRD Section A4 and CP1 Task 7: Do not install external email dependencies without credentials.
  - Implement a configuration boundary: When `EMAIL_VERIFICATION_REQUIRED=false` (default for local development and offline test environments), accounts register and activate directly. When `true`, email verification tokens are recorded in `customer_email_verifications` table.
  - Under no circumstances will the portal pretend that an unverified external email was delivered.

---

## 2. Google OAuth Credentials Environment Dependency
- **Severity:** Environment Gating
- **Description:** Google Identity Services token verification requires a valid `GOOGLE_CLIENT_ID` in production.
- **Mitigation & Decision:**
  - In unit and integration test environments, verify Google token logic using standard cryptographic mock tokens and test fixtures asserting the Google Identity claims (`iss`, `aud`, `sub`, `email_verified`).
  - In live development, gate Google sign-in UI behind `VITE_GOOGLE_CLIENT_ID` environment presence.
  - Reject invalid or malformed Google ID tokens with `GOOGLE_TOKEN_INVALID` (401).

---

## 3. Dual App Workspace Ports
- **Severity:** Workspace Convention
- **Description:** `apps/web` (staff WMS) runs on default Vite port 5173. The customer portal must run independently without conflicting with staff development.
- **Mitigation & Decision:**
  - Configure `apps/customer-portal` on Vite port `5174`.
  - Configure Gateway CORS to allow origins `http://localhost:5173` (WMS) and `http://localhost:5174` (Customer Portal).
