# WAHrden v10.4 — Final Deliverables

Baseline: WAHrden v10.4 (locked 15 October 2026)
Stack: Next.js portals · NestJS API / Policy Decision Point · MySQL 8.0 · MongoDB audit store · Cloudflare + Apache2 edge
External services: WAH4Clinic (WAH4C), WAH4Hospital (WAH4H), WAH4PCE (External Interoperability Service)

Every diagram comes in three formats: `.puml` (PlantUML source, edit this), `.png` (paste into Word), `.svg` (scalable).
File names start with the Final Paper figure number they replace (for example `Figure_XII_UC-AGA-01`).

## Folder map

| Folder | Contents | Final Paper location |
| --- | --- | --- |
| 01_Document_Reconciliation/0_1_1_Final_Paper_Alignment | The 30 changes that make the Final Paper match these diagrams (.docx, .pdf, .md) | Whole paper |
| 01_Document_Reconciliation/0_1_2_Step1_Reconciliation_Superseded | Step 1 reconciliation doc, kept for history; replaced by 0_1_1 | — |
| 02_UCD/0_2_1_UCDFD | Amendments to WAHrden_UCDFD_v10.4 Tables 2, 3, 14 and 15 | Tables X, XI, XXII, XXIII |
| 02_UCD/0_2_2_UCD_PNG · 0_2_3_UCD_PlantUML · 0_2_4_UCD_SVG | 12 use-case diagrams | Figures VIIIa–VIIIl |
| 03_Activity_Swimlane_Diagrams/0_3_1_AGA … 0_3_5_OSO | 21 swimlanes, one folder per use case | Figures XII–XXXII |
| 03_Activity_Swimlane_Diagrams/0_3_6_Appendix_G_Summary | Facility User Access Change summary (UC-AGA-05 → 06 → 02) | Figure XXXIV |
| 04_ERD_and_Database/0_4_1_ERD_Diagrams | ERD views a and b, plus the unified ERD | Figures XXXIIIa, XXXIIIb, XXXIIIc (new) |
| 04_ERD_and_Database/0_4_2_MySQL_Schema | WAHrden_Schema_v10.4.sql — 19 tables, MySQL 8.0 | Referenced by Figure XXXIIIc |
| 04_ERD_and_Database/0_4_3_MongoDB_Audit_Store | WAHrden_Audit_MongoDB_v10.4.js — audit_logs validator and roles | Referenced by Figure XXXIIIc |
| 04_ERD_and_Database/0_4_4_Verification_Tests | Constraint test fixtures (SQL) and audit validator test (Python) | — |
| 05_C4_Diagrams/0_5_1 … 0_5_4 | C4 Level 1 System Context to Level 4 Code | Figures IX, X, XI, XIa (new) |
| 06_Generator_Scripts | Scripts that regenerate the UCDs and the ERD/DDL, and the PlantUML label linter | — |

## Activity swimlane index

| Folder | Use case | Paper figure |
| --- | --- | --- |
| 0_3_1_1 | UC-AGA-01 Configure Roles and Permissions | XII |
| 0_3_1_2 | UC-AGA-02 Assign User Access | XIII |
| 0_3_1_3 | UC-AGA-03 Request Facility User Onboarding | XIV |
| 0_3_1_4 | UC-AGA-04 Review Facility User Onboarding Request | XV |
| 0_3_1_5 | UC-AGA-05 Request Facility User Access Change | XVI |
| 0_3_1_6 | UC-AGA-06 Review Facility User Access Change Request | XVII |
| 0_3_1_7 | UC-AGA-07 Authorize Service Access | XVIII |
| 0_3_2_1 | UC-ASS-01 Change Authentication Credential | XIX |
| 0_3_2_2 | UC-ASS-02 Recover Account Access | XX |
| 0_3_2_3 | UC-ASS-03 Authenticate User | XXI |
| 0_3_2_4 | UC-ASS-04 Terminate Active Session | XXII |
| 0_3_3_1 | UC-FMG-01 Onboard Healthcare Facility | XXIII |
| 0_3_3_2 | UC-FMG-02 Update Facility Information | XXIV |
| 0_3_3_3 | UC-FMG-03 Configure Facility Module Availability | XXV |
| 0_3_3_4 | UC-FMG-04 Request Facility Module Change | XXVI |
| 0_3_3_5 | UC-FMG-05 Review Facility Module Change Request | XXVII |
| 0_3_4_1 | UC-IAL-01 Create User Account | XXVIII |
| 0_3_4_2 | UC-IAL-02 Change User Account Status | XXIX |
| 0_3_4_3 | UC-IAL-03 Update Own Profile | XXX |
| 0_3_5_1 | UC-OSO-01 Review Operational & Security Information | XXXI |
| 0_3_5_2 | UC-OSO-02 Generate Operational Report | XXXII |

## Locked team decisions

1. WAH4PCE is a supporting actor in UC-IAL-03 and the primary actor in UC-AGA-07, with WAH4C and WAH4H.
2. "WAH4P" in older text is legacy shorthand for WAH4PCE; there are three external system actors.
3. The module and submodule naming map is an unnumbered table; Tables IX–XXIX keep their numbers.
4. "Runtime Authorization" is the canonical name of Submodule 3.3.
5. Approval is not execution: approving a request changes only its status; the change is applied separately (UC-IAL-01, UC-AGA-02 or UC-FMG-03).
6. Runtime authorization is fail-closed; an Authorized decision is never returned without its audit record.
7. Inactive status alone does not deny access; Deactivated does and invalidates sessions.

## Regenerating

- Render a diagram: `java -DPLANTUML_LIMIT_SIZE=16384 -jar plantuml.jar -tpng <file>.puml`
- UCDs: `python3 06_Generator_Scripts/UCD_generator.py <output_dir>`
- ERDs, MySQL DDL and MongoDB script: `python3 06_Generator_Scripts/ERD_and_schema_generator.py <output_dir>`
