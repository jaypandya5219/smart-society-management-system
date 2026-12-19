# Diagram 3 — Data Flow Diagram, Level 1

**Purpose:** Decompose the context process into the eight major functional processes, the data stores they use and the principal flows between them and the external actors.

```mermaid
flowchart TB
    %% External entities
    Resident["Resident / Tenant"]
    Guard["Security Guard"]
    Committee["Committee Member"]
    Admin["Society Admin"]
    SuperAdmin["Super Admin"]
    Visitor["Visitor"]
    Payment["Simulated Payment Gateway"]
    Otp["Simulated OTP Channel"]

    %% Processes
    P1("1.0<br/>Authentication &<br/>Access Control")
    P2("2.0<br/>Visitor &<br/>Gate Management")
    P3("3.0<br/>Billing &<br/>Payments")
    P4("4.0<br/>Complaint &<br/>SLA Management")
    P5("5.0<br/>Community &<br/>Amenity Services")
    P6("6.0<br/>Safety &<br/>Emergency Response")
    P7("7.0<br/>Administration,<br/>Analytics & Audit")
    P8("8.0<br/>Niva AI<br/>Assistant")

    %% Data stores
    D1[("D1 Users, roles<br/>& societies")]
    D2[("D2 Flats &<br/>occupancy")]
    D3[("D3 Visitors &<br/>blacklist")]
    D4[("D4 Bills &<br/>expenses")]
    D5[("D5 Complaints<br/>& SLA")]
    D6[("D6 Notices, amenities,<br/>polls, community")]
    D7[("D7 Safety, patrol<br/>& parking")]
    D8[("D8 Notifications<br/>& audit logs")]

    %% Authentication
    Resident -->|"email / password,<br/>OTP, registration"| P1
    Guard -->|"login"| P1
    Committee -->|"login"| P1
    Admin -->|"login"| P1
    SuperAdmin -->|"login"| P1
    P1 -->|"OTP request"| Otp
    Otp -->|"demo code"| P1
    P1 <-->|"verify account, role,<br/>society, session"| D1
    P1 -->|"JWT principal + RBAC context<br/>used by all protected processes"| P2
    P1 -->|"JWT principal"| P3
    P1 -->|"JWT principal"| P4
    P1 -->|"JWT principal"| P5
    P1 -->|"JWT principal"| P6
    P1 -->|"JWT principal"| P7
    P1 -->|"JWT principal"| P8

    %% Visitor
    Resident -->|"pre-approval, approve/reject"| P2
    Guard -->|"walk-in, verify, check-in/out"| P2
    Visitor -->|"pass / identity"| P2
    P2 <-->|"visitor, pass, risk,<br/>approval state"| D3
    P2 <-->|"flat ownership<br/>and resident link"| D2
    P2 -->|"visitor & gate events"| D8
    P2 -->|"approval request, entry<br/>and exit updates"| Resident
    P2 -->|"validity, pending queue,<br/>risk result"| Guard

    %% Billing
    Admin -->|"generate bills,<br/>record expenses"| P3
    Resident -->|"pay bill"| P3
    P3 <-->|"bills, payments,<br/>receipts, expenses"| D4
    P3 <-->|"flat & owner data"| D2
    P3 -->|"payment request"| Payment
    Payment -->|"transaction id"| P3
    P3 -->|"bills, receipts, reminders"| Resident
    P3 -->|"finance summary"| Admin
    P3 -->|"payment & reminder events"| D8

    %% Complaints
    Resident -->|"raise complaint,<br/>rate resolution"| P4
    Committee -->|"assign, update,<br/>resolve"| P4
    Admin -->|"assign, update,<br/>resolve"| P4
    P4 <-->|"complaints, SLA,<br/>feedback"| D5
    P4 -->|"status & feedback events"| D8
    P4 -->|"ticket status, SLA<br/>notifications"| Resident
    P4 -->|"SLA & category<br/>analytics"| Committee

    %% Community
    Resident -->|"book amenity, vote,<br/>post, RSVP"| P5
    Committee -->|"notices, polls,<br/>events, amenity management"| P5
    Admin -->|"notices, polls,<br/>amenity management"| P5
    P5 <-->|"notices, reads, amenities,<br/>bookings, polls, posts"| D6
    P5 -->|"publish / booking /<br/>vote events"| D8

    %% Safety and parking
    Resident -->|"SOS, guest parking,<br/>violation report"| P6
    Guard -->|"SOS response, patrol,<br/>violation handling"| P6
    P6 <-->|"SOS, contacts, patrol,<br/>parking, violations"| D7
    P6 -->|"SOS & safety events"| D8

    %% Admin / analytics
    Admin -->|"manage users & flats"| P7
    Committee -->|"oversight"| P7
    SuperAdmin -->|"onboard / manage societies"| P7
    P7 <-->|"users, roles, societies,<br/>flats"| D1
    P7 <-->|"occupancy"| D2
    P7 <-->|"audit & notification<br/>history"| D8
    P7 -->|"analytics, reports,<br/>CSV, audit trail"| Admin
    P7 -->|"platform totals & audit"| SuperAdmin

    %% AI assistant
    P8 -.->|"read-only context:<br/>bills, visitors, complaints"| D4
    P8 -.->|"read-only context:<br/>visitors"| D3
    P8 -.->|"read-only context:<br/>complaints"| D5
    P8 -.->|"read-only context:<br/>notices, amenities"| D6
    P8 -->|"answers, insights,<br/>forecasts, risk explanations"| Resident
    P8 -->|"insights & demand<br/>forecast"| Admin

    classDef process fill:#e0f2fe,color:#0c4a6e,stroke:#0284c7,stroke-width:2px;
    classDef store fill:#f0fdf4,color:#14532d,stroke:#16a34a;
    classDef actor fill:#f8fafc,color:#0f172a,stroke:#64748b;
    class P1,P2,P3,P4,P5,P6,P7,P8 process;
    class D1,D2,D3,D4,D5,D6,D7,D8 store;
    class Resident,Guard,Committee,Admin,SuperAdmin,Visitor,Payment,Otp actor;
```

**Process catalogue**

| Process | Responsibilities |
|---|---|
| 1.0 Authentication & Access Control | Registration, login, OTP/reset, JWT issuance/verification, RBAC, account activation. |
| 2.0 Visitor & Gate Management | Pre-approvals, walk-ins, AI risk scoring, blacklist, QR/pass verification, check-in/out, visitor analytics. |
| 3.0 Billing & Payments | Bill generation, late fees, simulated payment, receipts, expenses, reminders, finance summaries and CSV. |
| 4.0 Complaint & SLA Management | Ticket creation, priority/SLA assignment, auto-escalation, assignment, resolution, feedback and analytics. |
| 5.0 Community & Amenity Services | Notices/read receipts, amenity slots/bookings/payments, polls/votes, community posts/comments, events/RSVP. |
| 6.0 Safety & Emergency Response | SOS lifecycle, emergency contacts/intercom, patrol logs, parking slots/vehicles/guest bookings and violations. |
| 7.0 Administration, Analytics & Audit | Users, flats, societies, dashboards, reports, CSV, audit and platform-level oversight. |
| 8.0 Niva AI Assistant | Context-aware answers, admin insights, amenity forecasts, frequent-visitor analysis and risk previews. |

**Key points**

- Data stores are logical, not one physical table per store. D1, for example, covers `societies`, `users` and `flats` references; D6 groups all community content.
- Society-scoped access control is applied inside every process, so a valid JWT from one society cannot read another society's records.
- Audit and notification writes are cross-cutting flows. They are grouped under D8 to keep the diagram legible.
- The local AI engine is read-only with respect to domain data; it explains and forecasts but never mutates records.
