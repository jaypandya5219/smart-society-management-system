# Diagram 12 — Deployment Diagram

**Purpose:** Show the runtime topology for the demo and a production-style single-server deployment, including the browser, optional TLS reverse proxy, Node.js process, SQLite file and the development-only Vite server.

```mermaid
flowchart TB
    subgraph DEVICE["User device"]
        BROWSER["Modern browser<br/>Chrome · Edge · Firefox · Safari"]
        SPA["React SPA<br/>HTML · JS · CSS · Tailwind"]
        SOCKET_C["Socket.io client"]
        STORAGE[("Browser localStorage<br/>JWT · UI state")]
        CAMERA["Camera / QR scanner<br/>(optional, user permission)"]
    end

    subgraph EDGE["Edge / reverse proxy — optional production"]
        PROXY["Nginx / Caddy<br/>TLS termination<br/>HTTPS · WSS"]
    end

    subgraph APPSERVER["Application server — single Node.js machine"]
        NODE["Node.js 22.5+ runtime"]
        EXPRESS["Express API<br/>port 5000"]
        SOCKET_S["Socket.io server<br/>(same HTTP server)"]
        STATIC["Static file host<br/>client/dist"]
        AI["Local AI engine<br/>(in-process)"]
        SERVICES["Notification / audit<br/>services"]
        ENVFILE["server/.env<br/>JWT_SECRET · PORT<br/>CLIENT_ORIGIN · NODE_ENV"]
    end

    subgraph DATA["Persistent storage"]
        DB[("server/data/society.db<br/>SQLite · WAL mode")]
        BACKUP["File-system backup<br/>(ops responsibility)"]
    end

    subgraph SIM["Simulated external services"]
        PAY["Payment gateway<br/>local simulation"]
        OTP["OTP / SMS / email<br/>demo output"]
    end

    subgraph DEV["Development only"]
        VITE["Vite dev server<br/>port 5173"]
        HOT["HMR + /api and<br/>/socket.io proxy"]
    end

    BROWSER --> SPA
    SPA --> STORAGE
    SPA --> SOCKET_C
    SPA -.-> CAMERA
    BROWSER -->|"HTTPS 443<br/>REST / JSON"| PROXY
    SOCKET_C -->|"WSS 443"| PROXY
    PROXY -->|"HTTP 5000"| EXPRESS
    PROXY -->|"WS 5000"| SOCKET_S

    EXPRESS --> NODE
    SOCKET_S --> NODE
    EXPRESS --> STATIC
    EXPRESS --> AI
    EXPRESS --> SERVICES
    EXPRESS -->|"read / write"| DB
    AI -.->|"read-only"| DB
    SERVICES -->|"notifications + audit"| DB
    ENVFILE -.-> EXPRESS
    ENVFILE -.-> SOCKET_S
    DB -.-> BACKUP

    EXPRESS -.->|"payment request"| PAY
    EXPRESS -.->|"OTP request"| OTP

    BROWSER -->|"http://localhost:5173"| VITE
    VITE --> HOT
    HOT -->|"proxy /api<br/>proxy /socket.io"| EXPRESS
    HOT -->|"proxy WS"| SOCKET_S

    classDef device fill:#e0f2fe,color:#0c4a6e,stroke:#0284c7;
    classDef server fill:#f0fdf4,color:#14532d,stroke:#16a34a;
    classDef data fill:#fef3c7,color:#78350f,stroke:#d97706;
    classDef sim fill:#f1f5f9,color:#334155,stroke:#94a3b8,stroke-dasharray: 4 3;
    classDef dev fill:#faf5ff,color:#581c87,stroke:#9333ea,stroke-dasharray: 5 3;
    class BROWSER,SPA,SOCKET_C,STORAGE,CAMERA device;
    class PROXY,NODE,EXPRESS,SOCKET_S,STATIC,AI,SERVICES,ENVFILE server;
    class DB,BACKUP data;
    class PAY,OTP sim;
    class VITE,HOT dev;
```

**Deployment modes**

| Mode | Topology | Notes |
|---|---|---|
| **Development** | Browser → Vite `:5173` → proxy → Express `:5000` → SQLite | HMR is available. Vite proxies `/api` and `/socket.io`; no CORS setup is required. |
| **Production-style demo** | Browser → Express `:5000` → SQLite | `npm run build` creates `client/dist`; Express serves both the SPA and API from one origin. |
| **Hardened deployment** | Browser → TLS reverse proxy (443) → Express `:5000` → SQLite | TLS/WSS at the proxy; `CLIENT_ORIGIN` restricted; `JWT_SECRET` supplied by the environment; database backed up. |

**Operational notes**

- The app is deliberately a **single deployable unit**: one Node.js process, one SQLite file, no Redis or external queue. This keeps the capstone demo runnable on a laptop.
- `JWT_SECRET` is never baked into the client bundle. The client only receives a signed token after login.
- SQLite runs in WAL mode; the `society.db`, `-wal` and `-shm` files live under `server/data/` and are git-ignored.
- For production: terminate TLS, set `NODE_ENV=production`, restrict `CLIENT_ORIGIN`, replace the demo `JWT_SECRET`, rotate demo credentials, put the database on a backed-up volume and add process supervision (systemd, PM2, Docker or a platform runner).
- Socket.io runs on the same HTTP server and uses the same authenticated handshake, so no separate realtime host is required.
- Payment and OTP adapters are simulated locally. A real deployment would replace them with provider SDKs and webhook verification; the application's domain flow would remain the same.
