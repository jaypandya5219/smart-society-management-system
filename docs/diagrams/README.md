# Smart Society — Design Diagrams

This folder contains the twelve design diagrams for the **Smart Society Management System — AI-Powered Visitor Management & Digital Community Services** capstone.

Every diagram is written in [Mermaid](https://mermaid.js.org/) so it can be rendered directly by GitHub, VS Code (Markdown Preview Mermaid Support), Obsidian, GitLab, Notion or the Mermaid Live Editor. The diagrams describe the implemented React + Express + SQLite + Socket.io application and the hardening layer (JWT/RBAC, Zod validation, rate limiting, Helmet, generic error responses).

| # | Diagram | File | What it shows |
|---|---|---|---|
| 1 | Flow Chart | [01-flowchart.md](01-flowchart.md) | End-to-end user journey across authentication, visitors, billing, complaints and community services |
| 2 | Data Flow Diagram — Level 0 (Context) | [02-dfd-level-0.md](02-dfd-level-0.md) | The system as one process, its external entities and the data crossing the boundary |
| 3 | Data Flow Diagram — Level 1 | [03-dfd-level-1.md](03-dfd-level-1.md) | The major processes, data stores and flows inside the platform |
| 4 | Data Flow Diagram — Level 2 | [04-dfd-level-2.md](04-dfd-level-2.md) | Decomposition of visitor and gate management into detailed processes |
| 5 | Use Case Diagram | [05-use-case.md](05-use-case.md) | Actors, system boundary and the use cases available to each role |
| 6 | Class Diagram | [06-class.md](06-class.md) | Domain model, associations and application-service classes |
| 7 | ER Diagram | [07-er.md](07-er.md) | Physical SQLite schema, keys and cardinalities |
| 8 | Sequence Diagram — Visitor Entry | [08-sequence-visitor.md](08-sequence-visitor.md) | Pre-approval, AI risk scoring, QR verification, check-in and notification flow |
| 9 | Sequence Diagram — Billing | [09-sequence-billing.md](09-sequence-billing.md) | Bill generation, simulated payment, receipt and notification flow |
| 10 | Activity Diagram | [10-activity-complaint.md](10-activity-complaint.md) | Complaint lifecycle with SLA tracking, escalation, resolution and feedback |
| 11 | Component Diagram | [11-component.md](11-component.md) | Client, server, security middleware, domain services, AI engine and data components |
| 12 | Deployment Diagram | [12-deployment.md](12-deployment.md) | Browser, reverse proxy, single Node.js server, SQLite file and optional development setup |

## Rendering

- **GitHub:** open any file — Mermaid blocks render automatically.
- **VS Code:** install *Markdown Preview Mermaid Support* and open the Markdown preview.
- **Mermaid Live Editor:** copy the contents of a `mermaid` code block into <https://mermaid.live>.
- **Static export:** run `npx @mermaid-js/mermaid-cli -i <file>.md -o <file>.svg` if an SVG/PNG is required for a report.

## Conventions

- Solid arrows are synchronous requests or data flows.
- Dashed arrows are asynchronous/realtime events, optional infrastructure or read-only context.
- Data stores use the cylinder shape; external entities are rectangles; processes are rounded rectangles/circles.
- The design assumes the hardened runtime: `helmet` headers, configurable rate limiting with exponential backoff, strict Zod schemas, environment-provided secrets and generic client-facing errors.
