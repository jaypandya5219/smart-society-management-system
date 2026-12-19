# Diagram 4 — Data Flow Diagram, Level 2 (Visitor & Gate Management)

**Purpose:** Decompose process **2.0 Visitor & Gate Management** from the Level 1 diagram into its detailed sub-processes, showing how a visitor request becomes an approved pass, a gate decision, a check-in/out record and analytics.

```mermaid
flowchart LR
    Visitor["Visitor / Guest"]
    Resident["Resident / Tenant"]
    Guard["Security Guard"]
    Admin["Society Admin / Committee"]

    P21("2.1<br/>Register pre-approval<br/>or walk-in")
    P22("2.2<br/>Assess AI risk &<br/>blacklist")
    P23("2.3<br/>Route approval /<br/>auto-approval")
    P24("2.4<br/>Issue & verify<br/>QR pass")
    P25("2.5<br/>Check-in /<br/>check-out")
    P26("2.6<br/>Visitor log, analytics<br/>& blacklist")
    P27("2.7<br/>Notify & audit")

    D2[("D2 Flats, users<br/>& societies")]
    D3[("D3 Visitors<br/>& passes")]
    D3B[("D3b Blacklist")]
    D8[("D8 Notifications<br/>& audit")]

    Resident -->|"name, phone, purpose,<br/>flat, schedule"| P21
    Guard -->|"walk-in details,<br/>photo, vehicle"| P21
    Admin -->|"pre-approval on behalf<br/>of a flat"| P21

    P21 -->|"validate flat &<br/>ownership"| D2
    D2 -->|"flat / resident<br/>confirmation"| P21
    P21 -->|"visitor candidate"| P22
    P22 -->|"query history &<br/>blacklist"| D3
    P22 -->|"blacklist lookup"| D3B
    D3 -->|"known / rejected /<br/>frequency history"| P22
    D3B -->|"match result"| P22
    P22 -->|"score, level, reasons,<br/>recommended action"| P23

    P23 -->|"pre-approved: auto_approved<br/>walk-in: pending"| D3
    P23 -->|"approval request<br/>(walk-in)"| Resident
    Resident -->|"approve / reject<br/>+ reason"| P23
    P23 -->|"approved / rejected<br/>state"| P24
    P23 -->|"decision event"| P27

    P24 -->|"pass code +<br/>QR payload"| D3
    P24 -->|"printable pass / QR"| Resident
    P24 -->|"pass or QR"| Visitor
    Guard -->|"pass code / scan"| P24
    P24 -->|"validity, expiry,<br/>approval state"| Guard

    P24 -->|"valid entry<br/>authorisation"| P25
    Guard -->|"check-in / check-out"| P25
    P25 -->|"status expected → inside<br/>inside → exited, timestamps"| D3
    P25 -->|"entry / exit event"| P27

    Admin -->|"analytics request,<br/>blacklist action"| P26
    P26 -->|"read visitor history,<br/>risk & duration"| D3
    P26 -->|"add / remove<br/>blacklist entry"| D3B
    P26 -->|"trends, categories,<br/>frequent visitors"| Admin

    P27 -->|"in-app notification"| Resident
    P27 -->|"gate alert / approval<br/>queue"| Guard
    P27 -->|"security summary"| Admin
    P27 -->|"notification + audit<br/>records"| D8

    classDef process fill:#e0f2fe,color:#0c4a6e,stroke:#0284c7,stroke-width:2px;
    classDef store fill:#f0fdf4,color:#14532d,stroke:#16a34a;
    classDef actor fill:#f8fafc,color:#0f172a,stroke:#64748b;
    class P21,P22,P23,P24,P25,P26,P27 process;
    class D2,D3,D3B,D8 store;
    class Visitor,Resident,Guard,Admin actor;
```

**Sub-process descriptions**

| Sub-process | Inputs | Outputs |
|---|---|---|
| 2.1 Register pre-approval or walk-in | Visitor details, flat, schedule, photo, vehicle, actor role | Validated candidate record and flat/resident link |
| 2.2 Assess AI risk & blacklist | Candidate, visitor history, blacklist, time/category | 0–100 risk score, level, explainable reasons, recommendation |
| 2.3 Route approval / auto-approval | Risk result, request type | `auto_approved`, `pending`, `approved`, `rejected` or `expired` state |
| 2.4 Issue & verify QR pass | Approved visitor, pass code/QR, schedule | Printable QR/pass and a server-side validity decision |
| 2.5 Check-in / check-out | Guard action, valid pass, timestamps | `expected → inside → exited` state and entry/exit times |
| 2.6 Visitor log, analytics & blacklist | Visitor history, filters, blacklist actions | Logs, trends, frequent visitors, blacklist records |
| 2.7 Notify & audit | State-change events | In-app notifications, Socket.io events, audit entries |

**Key points**

- The AI engine only **recommends**; the approval state and gate decision remain server-authoritative.
- Pre-approved passes are auto-approved but still expire at `scheduled_to`. Walk-ins stay `pending` until a resident or manager approves them.
- Blacklisted visitors are rejected before any pass is issued, and the attempt is audited.
- All state transitions are guarded (for example, only `approved`/`auto_approved` visitors can be checked in, and only `inside` visitors can be checked out).
- The visitor's photo and optional image hash are stored as a validated image data URL and a 64-bit dHash, not as executable files.
