# WAH4Security

Stored here are the files pertaining to the WAH4Security team's, TheseCAYA, project. 

Due to the nature of TheseCAYA's requirements, two project repositories shall be linked in this repository.

Links to the projects:
WAHrden Admin Portal — https://github.com/APC-SoCIT/WAHrden-Administrative-Portal

SSO Login Page — pending (a first UI prototype of the SSO sign-in is included in [`wahrden-ui/`](wahrden-ui/))

## WAHrden v10.4 final deliverables (current baseline)

[`WAHrden_v10.4_Final_Deliverables/`](WAHrden_v10.4_Final_Deliverables/) is the locked v10.4 baseline (15 October 2026): use-case diagrams, 21 activity swimlanes, ERDs, the MySQL schema, the MongoDB audit store, C4 diagrams levels 1 to 4, and the scripts that regenerate them. Stack: Next.js portals, NestJS API / Policy Decision Point, MySQL 8.0, MongoDB audit store, Cloudflare + Apache2 edge. Start with its [`00_README.md`](WAHrden_v10.4_Final_Deliverables/00_README.md).

| Folder | Contents |
| --- | --- |
| `01_Document_Reconciliation` | The 30 changes that make the Final Paper match the diagrams |
| `02_UCD` | 12 use-case diagrams (PNG, PlantUML, SVG) and the UCDFD amendments |
| `03_Activity_Swimlane_Diagrams` | 21 swimlanes plus the Appendix G summary |
| `04_ERD_and_Database` | ERDs, `WAHrden_Schema_v10.4.sql` (19 tables), `WAHrden_Audit_MongoDB_v10.4.js`, verification tests |
| `05_C4_Diagrams` | C4 levels 1 to 4 |
| `06_Generator_Scripts` | UCD, ERD/DDL generators and the PlantUML label linter |

The older `WAH4Security_ActivityDiagram_Swimlanes/` and `WAH4Security_C4Diagrams/` folders are earlier drafts, superseded by the v10.4 versions above. They are kept for history only.

## WAHrden UI prototype

[`wahrden-ui/`](wahrden-ui/) holds the initial UI/UX foundation for the centralized WAHrden platform, built from the WAH Batch 2 UI Guidelines (Figma). It is a front-end prototype with demo data and no real authentication.

Views: SSO sign-in, governance overview, module registry for WAH4Clinic, WAH4Hospital and WAH4PCE, user access, role permissions (RBAC), approval queue, sessions and audit log.

Run it:

```bash
cd wahrden-ui
npm install
npm run dev
```

Design token values were sampled from screenshots of the Figma file, so they are approximations until the official tokens are applied. See [`wahrden-ui/docs/DESIGN-TOKENS.md`](wahrden-ui/docs/DESIGN-TOKENS.md) and [`wahrden-ui/README.md`](wahrden-ui/README.md).
