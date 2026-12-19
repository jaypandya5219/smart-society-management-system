# Diagram 5 — Use Case Diagram

**Purpose:** Define the system boundary and show the primary use cases available to the seven actors. The diagram is deliberately high-level; the full role/route matrix is maintained in the README.

```mermaid
flowchart LR
    %% Actors
    SA["👤<br/>Super Admin"]
    AD["👤<br/>Society Admin"]
    CM["👤<br/>Committee Member"]
    RS["👤<br/>Resident"]
    TN["👤<br/>Tenant"]
    GD["👤<br/>Security Guard"]
    VS["👤<br/>Visitor"]

    subgraph System["Smart Society Management System"]
        direction TB

        subgraph Auth["Identity & profile"]
            UC1(["Login, register or<br/>recover password"])
            UC2(["Manage profile,<br/>password & notifications"])
        end

        subgraph VisitorUC["Visitor & gate"]
            UC3(["Pre-approve visitor"])
            UC4(["Register walk-in visitor"])
            UC5(["Approve or reject visitor"])
            UC6(["Verify pass, check in/out"])
            UC7(["View visitor log,<br/>risk & analytics"])
            UC8(["Manage blacklist"])
            UC9(["Present pass at gate"])
        end

        subgraph BillingUC["Billing & finance"]
            UC10(["View / generate bills"])
            UC11(["Pay bill & download receipt"])
            UC12(["Track expenses &<br/>finance reports"])
        end

        subgraph ComplaintUC["Complaints & SLA"]
            UC13(["Raise complaint"])
            UC14(["Assign, update or<br/>resolve complaint"])
            UC15(["Rate resolution &<br/>give feedback"])
        end

        subgraph CommunityUC["Community services"]
            UC16(["Publish / read notices"])
            UC17(["Book / manage amenities"])
            UC18(["Vote / manage polls"])
            UC19(["Post, comment, RSVP<br/>& community events"])
            UC20(["Manage parking &<br/>report violations"])
        end

        subgraph SafetyUC["Safety"]
            UC21(["Raise or respond to SOS"])
            UC22(["Log patrol round"])
        end

        subgraph AdminUC["Administration & intelligence"]
            UC23(["Manage residents,<br/>staff & flats"])
            UC24(["Onboard / manage societies"])
            UC25(["View analytics, reports<br/>& audit trail"])
            UC26(["Ask Niva AI assistant"])
        end
    end

    %% Super admin
    SA --> UC1
    SA --> UC2
    SA --> UC24
    SA --> UC25
    SA --> UC26

    %% Society admin
    AD --> UC1
    AD --> UC2
    AD --> UC3
    AD --> UC4
    AD --> UC5
    AD --> UC6
    AD --> UC7
    AD --> UC8
    AD --> UC10
    AD --> UC11
    AD --> UC12
    AD --> UC13
    AD --> UC14
    AD --> UC16
    AD --> UC17
    AD --> UC18
    AD --> UC19
    AD --> UC20
    AD --> UC21
    AD --> UC23
    AD --> UC25
    AD --> UC26

    %% Committee
    CM --> UC1
    CM --> UC2
    CM --> UC3
    CM --> UC5
    CM --> UC6
    CM --> UC7
    CM --> UC8
    CM --> UC10
    CM --> UC12
    CM --> UC13
    CM --> UC14
    CM --> UC16
    CM --> UC17
    CM --> UC18
    CM --> UC19
    CM --> UC20
    CM --> UC21
    CM --> UC23
    CM --> UC25
    CM --> UC26

    %% Resident
    RS --> UC1
    RS --> UC2
    RS --> UC3
    RS --> UC5
    RS --> UC7
    RS --> UC10
    RS --> UC11
    RS --> UC13
    RS --> UC15
    RS --> UC16
    RS --> UC17
    RS --> UC18
    RS --> UC19
    RS --> UC20
    RS --> UC21
    RS --> UC26

    %% Tenant
    TN --> UC1
    TN --> UC2
    TN --> UC3
    TN --> UC5
    TN --> UC7
    TN --> UC10
    TN --> UC13
    TN --> UC15
    TN --> UC16
    TN --> UC17
    TN --> UC18
    TN --> UC19
    TN --> UC20
    TN --> UC21
    TN --> UC26

    %% Guard
    GD --> UC1
    GD --> UC2
    GD --> UC4
    GD --> UC6
    GD --> UC7
    GD --> UC8
    GD --> UC20
    GD --> UC21
    GD --> UC22
    GD --> UC26

    %% Visitor is a secondary actor at the gate
    VS --> UC9
    UC9 -.->|"presents pass /<br/>identity"| UC6

    classDef actor fill:#e0f2fe,color:#0c4a6e,stroke:#0284c7,stroke-width:2px;
    classDef usecase fill:#f8fafc,color:#0f172a,stroke:#64748b;
    class SA,AD,CM,RS,TN,GD,VS actor;
    class UC1,UC2,UC3,UC4,UC5,UC6,UC7,UC8,UC9,UC10,UC11,UC12,UC13,UC14,UC15,UC16,UC17,UC18,UC19,UC20,UC21,UC22,UC23,UC24,UC25,UC26 usecase;
```

**Actor notes**

| Actor | Scope |
|---|---|
| **Super Admin** | Platform-level only: societies, cross-society totals, platform audit and Niva. |
| **Society Admin** | Full authority inside one society, including user/flat management, billing, gate, notices, amenities, polls, safety and analytics. |
| **Committee Member** | Oversight and day-to-day community management; can edit residents but cannot perform destructive admin actions such as deleting expenses or creating society admins. |
| **Resident** | Own flat's visitors and bills, complaints, amenities, polls, community, parking and SOS. |
| **Tenant** | Similar to resident for community services; billing is view-only and payment is not available. |
| **Security Guard** | Gate operations, pass verification, walk-ins, patrol, parking violations, SOS response and visitor risk visibility. |
| **Visitor** | No application account; presents a resident-issued pass/QR or identity at the gate. |

**Key points**

- The system boundary is the React SPA + Express API. The "present pass at gate" use case is a secondary interaction that feeds the guard's verification use case.
- Use cases are authorised twice: route guards hide disallowed UI, and server-side `requireRole` checks remain authoritative.
- `<<include>>` relationships (for example, every protected use case includes authentication) are omitted to avoid a web of identical edges; authentication is shown as its own use case.
