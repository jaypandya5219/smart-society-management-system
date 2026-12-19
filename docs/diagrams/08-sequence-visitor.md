# Diagram 8 — Sequence Diagram: Visitor Pre-Approval, Verification & Check-In

**Purpose:** Trace the core visitor workflow across the resident, React SPA, Express API, security middleware, local AI engine, SQLite, notification service and guard. The same workflow handles walk-ins through the pending-approval branch.

```mermaid
sequenceDiagram
    autonumber
    actor R as Resident
    participant UI as React SPA
    participant API as Express API
    participant SEC as Auth + RBAC
    participant VS as Visitor Service
    participant AI as Local AI Engine
    participant DB as SQLite
    participant N as Notifications + Socket.io
    actor G as Security Guard

    R->>UI: Submit pre-approval<br/>(name, phone, flat, purpose, window)
    UI->>API: POST /api/visitors/preapprove<br/>Bearer JWT + JSON body
    API->>SEC: Verify JWT, active user, role and society scope
    SEC-->>API: Principal + role
    API->>VS: Validate strict Zod schema<br/>(types, lengths, phone, dates, image)
    VS->>DB: Validate flat belongs to society<br/>and, for residents, to the user
    DB-->>VS: Flat / resident link
    VS->>AI: assessRisk(name, phone, category, flat, scheduled_from)
    AI->>DB: Read blacklist, past visitors,<br/>rejections, frequency and hour
    DB-->>AI: Visitor history + blacklist result
    AI-->>VS: score 0–100, level, reasons, recommended action

    alt Visitor is blacklisted
        VS-->>UI: 403 generic denial + risk explanation
        UI-->>R: Show "cannot pre-approve" message
        Note over VS,DB: Security event is audited<br/>and no pass is created
    else Visitor is eligible
        VS->>DB: INSERT visitor<br/>(auto_approved, pass_code, risk, created_by)
        DB-->>VS: visitor id + persisted row
        VS->>N: notify guard/admin + audit<br/>(pre-approval event)
        N-->>G: Socket.io visitor:update
        VS-->>UI: 201 visitor + pass code + risk
        UI-->>R: Render printable pass / QR
    end

    G->>UI: Open Gate Console and scan QR<br/>or type the pass code
    UI->>API: POST /api/visitors/verify<br/>{ code }
    API->>SEC: Check guard/admin role and society
    API->>VS: Validate code format + look up pass
    VS->>DB: SELECT visitor by pass_code + society
    DB-->>VS: Visitor, schedule, approval and status
    VS-->>API: validity, expired, alreadyInside, safe message
    API-->>UI: Verification result

    alt Pass is valid and visitor is expected
        UI-->>G: Show visitor summary and "Ready to check in"
        G->>UI: Confirm check-in
        UI->>API: POST /api/visitors/:id/checkin
        API->>SEC: Re-check role and society
        API->>VS: Enforce state transition expected → inside
        VS->>DB: UPDATE status='inside', entry_time=now
        VS->>N: Notify resident + admin, audit, emit visitor:checkin
        N-->>R: Realtime in-app notification
        VS-->>UI: Check-in confirmed
        UI-->>G: Visitor inside, show exit action
    else Pass invalid, expired, rejected or pending
        VS-->>UI: valid=false + reason code/message
        UI-->>G: Do not open gate<br/>request resident approval or deny entry
    end

    opt Visitor leaves the society
        G->>UI: Check out
        UI->>API: POST /api/visitors/:id/checkout
        API->>VS: Enforce inside → exited
        VS->>DB: UPDATE status='exited', exit_time=now
        VS->>N: Notify resident, audit, emit visitor:checkout
    end

    Note over R,G: Walk-in variant: the guard creates the visitor with<br/>POST /api/visitors (pending), the resident approves/rejects,<br/>then the same verify → check-in flow applies.
```

**Key points**

- The API never trusts the client's claimed role or flat. The JWT is verified, the user is reloaded, and the visitor/Flat is scoped to the user's society.
- Zod rejects malformed bodies before controller logic runs. Phone numbers, names, purpose, schedule and optional image data URLs are constrained.
- AI risk reasons are stored and returned so a guard/resident can understand the decision; the AI does not mutate approval state.
- `verify` is read-only. Check-in/check-out are separate state transitions with explicit guards, and each writes an audit record and realtime event.
- Error responses use stable generic messages; stack traces and database errors stay in server logs.
