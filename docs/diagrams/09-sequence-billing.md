# Diagram 9 — Sequence Diagram: Bill Generation, Payment & Receipt

**Purpose:** Trace a complete billing cycle: an admin generates monthly maintenance bills, a resident pays through the simulated gateway, the server applies any late fee, records the transaction and issues a printable receipt.

```mermaid
sequenceDiagram
    autonumber
    actor A as Society Admin
    participant AUI as Admin SPA
    participant API as Express API
    participant SEC as Auth + RBAC
    participant BS as Billing Service
    participant DB as SQLite
    participant PG as Simulated Payment Gateway
    participant N as Notifications + Socket.io
    actor R as Resident

    A->>AUI: Choose period and click "Generate bills"
    AUI->>API: POST /api/billing/generate<br/>{ period: YYYY-MM }
    API->>SEC: Verify JWT, admin role and society
    SEC-->>API: Principal
    API->>BS: Validate period format and request scope
    BS->>DB: Read occupied flats for the society
    DB-->>BS: Flats + maintenance amounts
    loop Each occupied flat
        BS->>DB: Check existing bill for flat + period
        alt No bill exists
            BS->>DB: INSERT bill (amount, total, due date, status)
        else Bill already exists
            Note over BS,DB: Skip duplicate, unique(flat_id, period)<br/>protects the database as well
        end
    end
    BS->>N: Notify admin/committee + audit
    BS-->>AUI: created / skipped counts + period
    AUI-->>A: Generation summary

    R->>AUI: Open Bills & Payments
    AUI->>API: GET /api/billing
    API->>SEC: Verify resident/tenant scope
    API->>BS: Filter by the resident's flat
    BS->>DB: SELECT bills + summary + trend
    DB-->>BS: Bills and aggregates
    BS-->>AUI: Bills, outstanding summary, canPay flag
    AUI-->>R: Render unpaid and paid bills

    R->>AUI: Select an unpaid bill and confirm payment
    AUI->>API: POST /api/billing/:id/pay<br/>{ method: UPI | Card | NetBanking }
    API->>SEC: Verify resident role and bill ownership
    API->>BS: Validate method and bill state
    BS->>DB: SELECT bill + flat + society
    DB-->>BS: Bill details
    alt Already paid or not the resident's bill
        BS-->>AUI: 400/403 generic error
        AUI-->>R: Show "payment not available"
    else Payable
        BS->>BS: Calculate late fee when due date has passed
        BS->>PG: Authorise simulated payment (amount, method)
        PG-->>BS: Simulated transaction id / success
        BS->>DB: UPDATE status='paid', paid_at, method,<br/>txn_id, receipt_no, total
        BS->>N: Notify owner/tenant + admin, audit PAY_BILL
        N-->>R: Socket.io notification:new
        BS-->>AUI: payment summary + receiptUrl
        AUI-->>R: Show success and receipt action
    end

    R->>AUI: Open / download receipt
    AUI->>API: GET /api/billing/:id/receipt
    API->>SEC: Verify ownership or manager role
    API->>BS: Load paid bill + society + flat
    BS->>DB: SELECT receipt data
    DB-->>BS: Receipt fields
    BS-->>AUI: Receipt JSON
    AUI-->>R: Printable receipt

    A->>AUI: View finance dashboard
    AUI->>API: GET /api/billing/finance
    API->>BS: Aggregate six-month income, expenses, payments
    BS->>DB: SELECT bills, expenses, recent payments
    DB-->>BS: Aggregates
    BS-->>AUI: Trend, expense breakdown, totals
```

**Key points**

- Bill generation is idempotent per flat/period. The `UNIQUE(flat_id, period)` constraint is the final guard against duplicates.
- Payments are simulated. The server still treats the operation as a state transition: ownership, bill status, late-fee calculation and receipt number are all server-side.
- The transaction id and receipt number are generated server-side; the client cannot submit an arbitrary payment amount or receipt.
- Owner and tenant notifications are emitted through the notification service, which also pushes `notification:new` over Socket.io.
- Receipts are only available for paid bills and are scoped to the bill's flat or a manager role.
