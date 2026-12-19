# Diagram 2 — Data Flow Diagram, Level 0 (Context)

**Purpose:** Present the complete system as a single process and show which external entities exchange data with it. At this level the internal modules, database and AI engine are hidden.

```mermaid
flowchart LR
    Visitor["Visitor / Guest"]
    Resident["Resident / Tenant"]
    Committee["Committee Member"]
    Admin["Society Admin"]
    SuperAdmin["Super Admin"]
    Guard["Security Guard"]
    Payment["Simulated Payment<br/>Gateway"]
    Otp["Simulated OTP<br/>Channel"]

    System(("0<br/>Smart Society<br/>Management System"))

    Resident -->|"visitor details, complaints,<br/>payments, bookings, votes, SOS"| System
    System -->|"passes & QR, bills, notices,<br/>status updates, analytics"| Resident

    Guard -->|"walk-in visitor, pass code,<br/>check-in/out, patrol, SOS response"| System
    System -->|"validity result, pending approvals,<br/>risk score, alert queue"| Guard

    Visitor -->|"identity, purpose, pass/QR<br/>presented at gate"| System
    System -->|"entry decision / denial reason"| Visitor

    Committee -->|"complaint actions, notices, polls,<br/>amenity management"| System
    System -->|"society reports, SLA analytics,<br/>read receipts, audit trail"| Committee

    Admin -->|"users, flats, bills, notices,<br/>amenities, society settings"| System
    System -->|"occupancy, finance, visitor and<br/>complaint dashboards"| Admin

    SuperAdmin -->|"society onboarding,<br/>platform administration"| System
    System -->|"cross-society totals,<br/>platform audit"| SuperAdmin

    System -->|"payment request"| Payment
    Payment -->|"authorisation + transaction id<br/>(simulated)"| System

    System -->|"OTP delivery request"| Otp
    Otp -->|"demo OTP / delivery result<br/>(simulated)"| System
```

**External entities**

| Entity | Primary interaction |
|---|---|
| Visitor / Guest | Presents a pass or identity at the gate; does not sign in to the app. |
| Resident / Tenant | Pre-approves visitors, pays bills, raises complaints, books amenities, votes, raises SOS. |
| Security Guard | Registers walk-ins, verifies passes, checks visitors in/out, logs patrols and responds to SOS. |
| Committee Member | Manages complaints/notices/polls/amenities and views oversight analytics. |
| Society Admin | Full society administration, billing, residents, flats, audit and reporting. |
| Super Admin | Creates and manages societies; views platform-wide audit and totals. |
| Simulated Payment Gateway | Returns a simulated authorisation and transaction identifier. |
| Simulated OTP Channel | Stands in for SMS/email OTP delivery; the demo returns the code to the client. |

**Key points**

- The system boundary contains the React SPA, Express API, local AI engine, SQLite database and Socket.io server.
- No paid external service is required. Payment settlement and OTP delivery are deliberately simulated; in-app notifications and realtime updates are real.
- Every inbound flow is subject to authentication (except public auth/registration endpoints), role checks, strict schema validation and rate limiting.
