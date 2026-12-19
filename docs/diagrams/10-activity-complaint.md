# Diagram 10 — Activity Diagram: Complaint Resolution with SLA

**Purpose:** Model the complaint lifecycle from a resident raising a ticket through validation, SLA assignment, assignment/repair, escalation, resolution and feedback.

```mermaid
flowchart TD
    Start((Start)) --> Raise["Resident / tenant submits<br/>title, description, category,<br/>priority and optional photo"]
    Raise --> Validate["API validates JWT, role,<br/>flat scope and strict Zod schema"]
    Validate --> Valid{"Input valid and<br/>photo a safe image<br/>data URL?"}

    Valid -- "No" --> Reject["Return 400 with<br/>safe validation message"]
    Reject --> End((End))

    Valid -- "Yes" --> Sla["Map priority to SLA:<br/>urgent 6h · high 24h<br/>medium 48h · low 72h"]
    Sla --> Create["Create ticket CMP-xxxx<br/>status=open, due_at=now+SLA"]
    Create --> Notify["Notify admin & committee<br/>write audit log"]
    Notify --> Queue["Manager reviews<br/>complaint queue"]

    Queue --> Assign["Assign staff / vendor<br/>status=assigned"]
    Assign --> Work["Work in progress<br/>status=in_progress"]
    Work --> Done{"Issue resolved?"}

    Done -- "No" --> Due{"SLA due date<br/>passed?"}
    Due -- "No" --> Work
    Due -- "Yes" --> Escalate["Auto-escalate<br/>status=escalated<br/>notify committee"]
    Escalate --> Work

    Done -- "Yes" --> Resolve["Manager marks resolved<br/>resolved_at=now<br/>notify resident"]
    Resolve --> Feedback{"Resident gives<br/>rating / feedback?"}

    Feedback -- "Yes" --> Rate["Validate rating 1–5<br/>store rating + feedback<br/>notify managers"]
    Feedback -- "No" --> Close["Manager closes ticket<br/>status=closed"]
    Rate --> Close
    Close --> Analytics["Update complaint analytics<br/>SLA, category, satisfaction"]
    Analytics --> Audit["Write audit log"]
    Audit --> End

    classDef step fill:#e0f2fe,color:#0c4a6e,stroke:#0284c7;
    classDef decision fill:#fef3c7,color:#78350f,stroke:#d97706;
    classDef error fill:#fee2e2,color:#7f1d1d,stroke:#dc2626;
    classDef success fill:#dcfce7,color:#14532d,stroke:#16a34a;
    class Raise,Validate,Sla,Create,Notify,Queue,Assign,Work,Escalate,Resolve,Rate,Close,Analytics,Audit step;
    class Valid,Done,Due,Feedback decision;
    class Reject error;
    class Start,End success;
```

**Flow notes**

| Stage | Server behaviour |
|---|---|
| Submission | `POST /api/complaints` requires resident, tenant, admin or committee. A flat must be linked. Title and description are mandatory. |
| Validation | Strict schema checks title/description length, category, priority enum and optional image data URL (allowed MIME types, base64 shape and size cap). |
| SLA | Priority maps to 6/24/48/72 hours. `due_at` is computed server-side; the client cannot set it. |
| Escalation | When management loads the list, overdue open/assigned/in-progress tickets are updated to `escalated`. Analytics also expose breached tickets. |
| Resolution | `PATCH /api/complaints/:id` accepts only known statuses, assignment and priority. `resolved_at` is stamped for resolved/closed. |
| Feedback | Only the resident/tenant who raised the ticket can rate it, only after resolution, with a clamped 1–5 rating. |
| Audit | Raise, update, escalate and feedback actions all write to `audit_logs`, and notifications go to the resident/managers as appropriate. |

**Key points**

- The SLA clock is server-side and cannot be extended by the client.
- Escalation is automatic rather than dependent on a manager remembering to act.
- Resolution and feedback are separate: a ticket can be resolved without a rating, but only a resolved/closed ticket can be rated.
- All user-facing failures are generic. Full exceptions and stack traces remain in server logs only.
