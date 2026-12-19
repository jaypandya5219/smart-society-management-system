# Diagram 1 — Flow Chart

**Purpose:** Show the end-to-end operating flow of the platform, from opening the web app and authenticating through the main role-specific journeys. The flow emphasises the visitor lifecycle because it is the core feature, then branches into billing, complaints, community, safety and administration.

```mermaid
flowchart TD
    Start([Start]) --> Open["Open Smart Society web app"]
    Open --> Session{"Valid JWT session?"}

    Session -- "No" --> Auth["Login / Register /<br/>OTP password reset"]
    Auth --> Creds{"Credentials valid?"}
    Creds -- "No" --> AuthError["Generic error +<br/>rate-limit backoff"]
    AuthError --> Auth
    Creds -- "Yes" --> Token["Issue JWT<br/>load role + society"]
    Session -- "Yes" --> Token

    Token --> Dash["Role-aware dashboard"]
    Dash --> Choice{"Choose module"}

    Choice -- "Visitors / Gate" --> Pre["Pre-approve visitor<br/>or register walk-in"]
    Pre --> Risk["AI risk score +<br/>blacklist & history check"]
    Risk --> Decision{"Blacklisted or<br/>rejected?"}

    Decision -- "Yes" --> Deny["Deny / reject entry<br/>notify guard, audit"]
    Decision -- "No" --> Pass["Issue pass code +<br/>printable QR pass"]
    Pass --> Verify["Guard verifies code<br/>or scans QR at gate"]
    Verify --> Valid{"Valid, approved<br/>and in window?"}

    Valid -- "No" --> Invalid["Show safe reason<br/>do not open gate"]
    Valid -- "Yes" --> CheckIn["Check in<br/>status = inside"]
    CheckIn --> Realtime["Notify resident<br/>Socket.io update"]
    Realtime --> CheckOut["Check out<br/>status = exited"]

    Choice -- "Billing" --> Bills["Generate / view bills"]
    Bills --> Pay["Simulated UPI / Card /<br/>Net Banking payment"]
    Pay --> Receipt["Receipt + notification<br/>+ finance update"]

    Choice -- "Complaints" --> Raise["Raise complaint<br/>with SLA due date"]
    Raise --> Resolve["Assign, resolve,<br/>rate feedback"]

    Choice -- "Community" --> Community["Notices, amenities,<br/>polls, parking, events"]
    Choice -- "Safety" --> Safety["SOS alert, patrol,<br/>emergency contacts"]
    Choice -- "Administration" --> Admin["Users, flats, societies,<br/>analytics, audit"]

    CheckOut --> Persist["Persist in SQLite<br/>emit audit + realtime event"]
    Receipt --> Persist
    Resolve --> Persist
    Community --> Persist
    Safety --> Persist
    Admin --> Persist
    Deny --> Persist
    Invalid --> Persist
    Persist --> End([End])

    classDef startEnd fill:#0f766e,color:#ffffff,stroke:#0f766e,stroke-width:2px;
    classDef decision fill:#fef3c7,color:#78350f,stroke:#d97706,stroke-width:1.5px;
    classDef secure fill:#e0f2fe,color:#0c4a6e,stroke:#0284c7;
    classDef deny fill:#fee2e2,color:#7f1d1d,stroke:#dc2626;
    class Start,End startEnd;
    class Session,Creds,Choice,Decision,Valid decision;
    class AuthError,Deny,Invalid deny;
    class Risk,Verify,Persist secure;
```

**Key points**

- Authentication is token-based. A missing/expired JWT redirects to the public auth screens; the server re-checks the user and role on every protected request.
- The visitor path combines pre-approved passes and guard-created walk-ins. Both are scored by the local AI engine and checked against the blacklist before a pass is usable.
- Gate verification is a separate server decision: a pass can exist but still be invalid because it is pending, rejected, expired or outside its scheduled window.
- Successful check-in/check-out, payments, complaints, bookings and SOS updates all write to SQLite, produce an audit record and trigger an in-app notification/realtime event.
- The flow is intentionally role-aware at the dashboard rather than fragmenting the application into separate front ends.
