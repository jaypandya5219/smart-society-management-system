# Diagram 11 — Component Diagram

**Purpose:** Show the major software components, their responsibilities and the interfaces between the React client, Express API, security middleware, domain services, local AI engine, Socket.io and SQLite.

```mermaid
flowchart TB
    subgraph CLIENT["Client — Browser / React SPA"]
        direction LR
        ROUTER["Router + Role Guards<br/>(React Router 7)"]
        CTX["Auth / App Context<br/>JWT + current user"]
        API_CLIENT["REST API Client<br/>(fetch + error handling)"]
        UI["UI Modules<br/>Dashboard · Visitors · Gate · Billing<br/>Complaints · Notices · Amenities · Polls<br/>Parking · Emergency · Admin · Niva"]
        SOCKET_C["Socket.io Client<br/>user + society rooms"]
        LOCAL["Local client helpers<br/>image resize · dHash · QR scanner"]
    end

    subgraph SERVER["Server — Node.js 22.5+ / Express"]
        direction TB
        HTTP["HTTP + Socket.io Server<br/>:5000"]
        STATIC["Static SPA Host<br/>client/dist"]
        HELMET["Helmet + CORS<br/>secure headers / origin allow-list"]
        LIMIT["Configurable Rate Limiter<br/>per-IP + per-account<br/>exponential backoff"]
        AUTH["Auth & RBAC<br/>JWT verify · bcrypt · requireRole"]
        ZOD["Zod Validation Layer<br/>body · query · params · image data URLs"]
        ROUTES["API Routers<br/>auth · visitors · billing · complaints<br/>notices · amenities · polls · community<br/>parking · emergency · admin · dashboard · ai"]
        SERVICES["Domain Services<br/>audit · notifications · CSV · scheduling"]
        AI["Local AI Engine<br/>risk scoring · insights · forecasts<br/>Niva intents · dHash match"]
        SOCKET_S["Socket.io Server<br/>authenticated rooms"]
        ERR["Central Error Handler<br/>generic responses · server-side logs"]
    end

    subgraph DATA["Data & Configuration"]
        DB[("SQLite database<br/>society.db · WAL")]
        ENV["Environment<br/>JWT_SECRET · PORT<br/>CLIENT_ORIGIN · NODE_ENV"]
    end

    subgraph SIM["Simulated External Services"]
        PAY["Payment gateway<br/>(local simulation)"]
        OTP["OTP / SMS / email<br/>(demo only)"]
    end

    UI --> CTX
    CTX --> ROUTER
    ROUTER --> API_CLIENT
    API_CLIENT -->|"HTTPS / JSON<br/>Bearer JWT"| HTTP
    LOCAL --> UI
    CTX --> SOCKET_C
    SOCKET_C <-->|"WebSocket<br/>authenticated handshake"| SOCKET_S

    HTTP --> STATIC
    HTTP --> HELMET
    HELMET --> LIMIT
    LIMIT --> AUTH
    AUTH --> ZOD
    ZOD --> ROUTES
    ROUTES --> SERVICES
    ROUTES --> AI
    SERVICES --> DB
    AI -.->|"read-only context"| DB
    SERVICES --> SOCKET_S
    ROUTES -->|"validation / auth /<br/>domain failures"| ERR
    HTTP -->|"unmatched errors"| ERR
    ERR --> STATIC

    ROUTES -->|"bill payment"| PAY
    AUTH -->|"OTP request"| OTP
    ENV -.-> AUTH
    ENV -.-> DB
    ENV -.-> LIMIT

    classDef client fill:#e0f2fe,color:#0c4a6e,stroke:#0284c7;
    classDef server fill:#f0fdf4,color:#14532d,stroke:#16a34a;
    classDef data fill:#fef3c7,color:#78350f,stroke:#d97706;
    classDef sim fill:#f1f5f9,color:#334155,stroke:#94a3b8,stroke-dasharray: 4 3;
    class ROUTER,CTX,API_CLIENT,UI,SOCKET_C,LOCAL client;
    class HTTP,STATIC,HELMET,LIMIT,AUTH,ZOD,ROUTES,SERVICES,AI,SOCKET_S,ERR server;
    class DB,ENV data;
    class PAY,OTP sim;
```

**Component responsibilities**

| Component | Responsibility |
|---|---|
| Router + Role Guards | Public-only and protected routes; role gates mirror, but do not replace, server RBAC. |
| Auth / App Context | Stores the JWT, loads `/api/auth/me`, exposes user/role, manages notifications and socket connection. |
| REST API Client | Adds the bearer token, parses JSON, normalises errors, handles session expiry. |
| UI Modules | Role-aware pages for every domain, charts (Recharts), printable passes/receipts and QR scanner. |
| Socket.io Client | Joins the authenticated user/society rooms and updates screens on gate, SOS and notification events. |
| HTTP + Socket.io Server | Single Express server that serves the API and (in production) the built SPA; Socket.io shares the HTTP server. |
| Helmet + CORS | Content-Security-Policy, nosniff, frame and referrer protections; origin allow-list from `CLIENT_ORIGIN`. |
| Rate Limiter | Separate auth/public/authenticated buckets, per-IP and per-account keys, exponential cooldown and `Retry-After`. |
| Auth & RBAC | bcrypt hashes, signed JWTs, active-user re-check, `requireRole` on every protected route. |
| Zod Validation | Strict object schemas; rejects unknown fields, invalid types, overlong strings, bad dates and unsafe image data URLs. |
| API Routers | One router per domain, mapping validated input to scoped SQL and services. |
| Domain Services | Audit logging, notification fan-out, email/SMS simulation, CSV generation and shared helpers. |
| Local AI Engine | Deterministic, explainable risk scoring, admin insights, amenity forecasts, Niva intents and dHash comparison. |
| Central Error Handler | Hides stack traces, internal paths and raw SQL errors; logs full details server-side and returns a request-safe message. |
| SQLite | Single-file relational store in WAL mode, seeded on first run; all society queries are scoped. |

**Key points**

- The client and server are separated by a narrow REST + WebSocket contract. The server remains authoritative for roles, ownership, state transitions and prices.
- Security is layered: Helmet/CORS → rate limit → JWT/RBAC → strict schema → route logic → central error handler.
- The AI engine is embedded in the server process, so no API keys or external AI service are required.
- Payment and OTP components are deliberately simulated adapters; replacing them with real providers would not change the domain interfaces.
