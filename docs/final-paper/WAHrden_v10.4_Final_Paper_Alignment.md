# WAHrden v10.4 — Final Paper Alignment

Oct 15, 2026 · @Aj

## Summary

To match the finalized diagrams, the Final Paper (TheseCAYA\_SSYADD1-FinalPaper) needs 30 changes: text edits, two new figures (XIa and XXXIIIc) and new images for all 39 existing diagram figures. The 21 use-case tables already match WAHrden\_UCDFD\_v10.4 word for word. Only Tables X, XI, XXII and XXIII change, where the diagrams settled points the tables left open.

Most of the remaining edits fix text that still calls the technology stack, the C4 code view and the ERD "undecided" or "conceptual". The team has now locked all three: Next.js and NestJS, MySQL 8.0 with a MongoDB audit store, a C4 Level 4 code view, and a physical ERD.

**How to apply.** Work through the change register in order. Each later section gives text ready to paste, keyed to the printed page and heading. Paste figures from the file map at the end. Figure and table numbers stay the same, except for the two lettered additions.

**This doc replaces** the Step 1 reconciliation doc (WAHrden v10.4 — Document Reconciliation). Its Gaps 1–3 and Team Decisions 1–4 appear below with WAH4PC renamed to WAH4PCE, so apply this doc instead of that one.

## Change register

The Final Paper needs 30 changes. Page numbers follow the paper's own Table of Contents. Tick each row off once it is applied.

| # | Page | Location in the Final Paper | Change | Diagram it aligns with | Done |
| --- | --- | --- | --- | --- | --- |
| 1 | iv | List of Figures | Add Figures XIa and XXXIIIc; retitle XXXIIIa and XXXIIIb | C4 L4, ERDs | \[ \] |
| 2 | 7 | Limitations of the Study, paragraph 1 | WAH4P → the three named services | UCDs, C4 L1 | \[ \] |
| 3 | 19 | Proposed Solution › Software, last paragraph | Replace "final technologies … shall be determined" with the locked stack | C4 L2–L4 | \[ \] |
| 4 | 20 | Paragraph after the Software list (figure references) | Update the figure ranges | All | \[ \] |
| 5 | 21 | Technical Feasibility, paragraph 2 | WAH4P → the three named services | UCDs, C4 L1 | \[ \] |
| 6 | 21 | Technical Feasibility, paragraphs 4–5 (integration) | State the PDP API and the REST/HTTPS integration | C4 L2–L3 | \[ \] |
| 7 | 22 | Technical Feasibility, paragraph 7 | Technologies now selected | C4 L2 | \[ \] |
| 8 | 24 | Prototype, paragraph 2 | Update figure range and wording | All | \[ \] |
| 9 | 26 | Table IV lead-in sentence | Name WAH4C, WAH4H and WAH4PCE | UCDs | \[ \] |
| 10 | 26–27 | Table IV, Participating WAH Service row | Replace the row (one row, no page split) | UCDs, C4 L1 | \[ \] |
| 11 | 28 | Table IV, Internal Automation row | Add the 51-day scheduler and audit writes | UC-IAL-02 swimlane, C4 L4 | \[ \] |
| 12 | 35 | Under the "Use Case Diagram" heading | Insert the naming-map note and unnumbered table | UCDs | \[ \] |
| 13 | 35–42 | Figures VIIIa–VIIIl | Replace all 12 images (WAH4PCE) | UCDs | \[ \] |
| 14 | 43 | Under the "Use Case Full Description" heading | Insert the audit-outcome note | All swimlanes | \[ \] |
| 15 | 47 | Table X (UC-IAL-02), AF-01 and AF-02 | "continues at Step 4.0" → "Step 3.2" | UC-IAL-02 swimlane | \[ \] |
| 16 | 48–50 | Table XI (UC-IAL-03) | Gap 2b fields, steps and EF-01 | UCD 01, UC-IAL-03 swimlane | \[ \] |
| 17 | 82–85 | Table XXII (UC-AGA-07) | Submodule, Gap 2c fields and steps, EF-03 wording | UCD 03\_3, UC-AGA-07 swimlane | \[ \] |
| 18 | 88 | Table XXIII (UC-FMG-01), Exception Flows | Extend EF-06; add EF-07 | UC-FMG-01 swimlane | \[ \] |
| 19 | 108 | C4 Diagrams section | Add intro; replace Figures IX–XI | C4 L1–L3 | \[ \] |
| 20 | 110 | After Figure XI | Insert new Figure XIa (C4 Code) | C4 L4 | \[ \] |
| 21 | 111 | Activity Diagrams section | Add intro; replace Figures XII–XXXII | 21 swimlanes | \[ \] |
| 22 | 132 | Conclusion, paragraph 2 | Technology now selected | C4 L2 | \[ \] |
| 23 | 149 | Appendix C, item 2 Architectural Design | Locked stack replaces "not finalized" | C4 L2, ERD | \[ \] |
| 24 | 149 | Appendix C, item 3 Implementation | Code view now from approved design | C4 L4 | \[ \] |
| 25 | 150 | Appendix C, Sprint 1 and Sprint 2 items | Name the schema model | ERD | \[ \] |
| 26 | 152 | Appendix E lead-in and REQ-03 row | Close the PB-009 gap | ERD, UC-AGA-02 swimlane | \[ \] |
| 27 | 155 | Appendix G lead-in | Replace (physical ERD, C4 range) | ERDs, C4 | \[ \] |
| 28 | 156–157 | Figures XXXIIIa and XXXIIIb | New captions, notes and images | ERDs | \[ \] |
| 29 | 157 | After Figure XXXIIIb | Insert new Figure XXXIIIc (unified ERD) | Master ERD | \[ \] |
| 30 | 158 | Figure XXXIV note | Replace image and note; delete the code-level paragraph | Appendix G swimlane, C4 L4 | \[ \] |

## Global terminology

Apply these four rules everywhere in the paper; the rest of this doc uses them in its replacement text.

1. **WAH4PCE, not WAH4PC or WAH4P.** The interoperability service is WAH4PCE throughout, matching every diagram and the WAH4PCE UCDFD. WAH4P (pp. 7 and 21) is legacy shorthand for this service (Team Decision 2). WAHrden has three external system actors, not four.
2. **First mention spells out all three services** as WAH4Clinic (WAH4C), WAH4Hospital (WAH4H) and WAH4PCE (External Interoperability Service). Actor and executor cells, and later mentions, use the short form: Participating WAH Service (WAH4C, WAH4H, or WAH4PCE).
3. **Return paths name one service.** Write "the requesting" (UC-AGA-07) or "the originating" (UC-IAL-03) Participating WAH Service, so the reply clearly goes only to the service that called.
4. **Locked technology stack.** Use these names wherever the paper mentions the platform's technology:

| Layer | Selected technology | Diagram |
| --- | --- | --- |
| Web portals | Next.js (React, TypeScript): Admin & Governance Portal; User Access Portal | C4 L2 |
| Edge | Cloudflare (DNS, WAF, DDoS) + Apache2 (TLS termination, reverse proxy), as in WAH's existing environment | C4 L2 |
| API and policy decision point | NestJS (Node.js, TypeScript), REST/JSON over HTTPS | C4 L2–L4 |
| Governance database | MySQL 8.0 (InnoDB, utf8mb4): 19 tables | ERDs XXXIIIa–c |
| Audit store | MongoDB: wahrden\_audit.audit\_logs, append-only | C4 L2, all swimlanes |

The current-system section (pp. 11–15) describes WAH's existing Laravel/MySQL environment. It stays unchanged.

## Front matter (change 1)

The List of Figures gains two lettered entries and two new titles. The List of Tables does not change, because the naming map is unnumbered (Team Decision 3).

| Entry | Action | New List of Figures line |
| --- | --- | --- |
| Figure XIa | Insert after Figure XI | Figure XIa. C4 Code Diagram: Runtime Authorization and Governance Request Engine … 111 |
| Figure XXXIIIa | Retitle | Figure XXXIIIa. Entity–Relationship Diagram: Access and Module Governance … 156 |
| Figure XXXIIIb | Retitle | Figure XXXIIIb. Entity–Relationship Diagram: Lifecycle and Requests … 157 |
| Figure XXXIIIc | Insert after Figure XXXIIIb | Figure XXXIIIc. Unified Entity–Relationship Diagram (MySQL 8.0 Schema) … 158 |

Refresh the page numbers after pasting: XIa and XXXIIIc each add a page, so every later entry moves down one.

## Introduction, Proposed Solution and Feasibility (changes 2–8)

These edits name the three services and replace the "to be determined" stack wording with the locked design. Each block replaces only the quoted text.

**Change 2 — Limitations of the Study, paragraph 1 (p. 7).** Replace "participating WAH applications such as WAH4P, WAH4C, WAH4H, or other healthcare service modules" with:

> participating WAH applications and services such as WAH4Clinic (WAH4C), WAH4Hospital (WAH4H), and WAH4PCE (External Interoperability Service)

**Change 3 — Proposed Solution › Technical Background › Software, last paragraph (p. 19).** Replace the whole paragraph beginning "The final technologies and integration mechanisms" with:

> WAHrden is implemented with one technology stack shared by the whole team. Two Next.js (React, TypeScript) web portals, the Admin & Governance Portal and the User Access Portal, call a single NestJS (Node.js, TypeScript) API service through a Cloudflare and Apache2 edge, the same edge arrangement WAH already operates. The NestJS service contains the five functional modules and acts as the Policy Decision Point for runtime authorization. Governance data is held in a MySQL 8.0 database of 19 tables, and every governance event is written to an append-only MongoDB audit store. Participating WAH services (WAH4C, WAH4H and WAH4PCE) call the API over HTTPS using REST/JSON. The credentials and account-association details for each service remain to be confirmed with the respective WAH system teams.

**Change 4 — paragraph after the Software list (p. 20).** Replace the paragraph beginning "The C4 Diagrams section (Figures IX–XI)" with:

> The C4 Diagrams section (Figures IX–XIa) presents the system context, container, component and code views. The Activity Diagrams section (Figures XII–XXXII) presents one swimlane activity diagram for each of the 21 use cases, grouped as Access Governance and Authorization, Authentication and Session Security, Facility and Module Governance, Identity and Account Lifecycle, and Operational and Security Oversight. Appendix G (Figures XXXIIIa–XXXIV) contains the entity–relationship diagrams of the MySQL 8.0 governance schema and a summary access-change activity diagram. These are approved design views for review, not evidence of completed implementation.

**Change 5 — Technical Feasibility, paragraph 2 (p. 21).** Replace "applications such as WAH4P, WAH4C, WAH4H, and other participating services" with:

> participating services such as WAH4Clinic (WAH4C), WAH4Hospital (WAH4H), and WAH4PCE (External Interoperability Service)

**Change 6 — Technical Feasibility, paragraphs 4 and 5 (p. 21).** Replace both paragraphs, from "Integration with existing WAH applications" to "integration capabilities of each participating service.", with:

> Integration with existing WAH applications is a significant technical consideration, because those applications may already maintain their own user accounts. WAHrden links such accounts to centralized identities through application account associations and exposes its governance functions as a REST/JSON API over HTTPS. A participating service sends each authorization request to the WAHrden Policy Decision Point. The Policy Decision Point evaluates the identity, account status, session, facility assignment, facility-specific roles and permissions, and facility module availability, then returns Authorized or Denied. The decision is fail-closed: a request whose context cannot be established is Denied, and the service enforces the returned decision in its own domain (Figures XVIII and XIa).
>
> The credential each service uses to call WAHrden, the procedure for associating existing accounts, and the endpoints each service exposes still depend on the interfaces, documentation and test environments of that service. They will be confirmed with the respective WAH system teams.

**Change 7 — Technical Feasibility, paragraph 7 (p. 22).** Replace the paragraph beginning "The project team has access to commonly available" with:

> The project team has selected openly available technologies for the platform: Next.js, NestJS, MySQL 8.0 and MongoDB, deployed behind Cloudflare and Apache2. Final infrastructure sizing and the integration details for each participating service remain to be established with WAH during implementation.

**Change 8 — Prototype (Mock Flow / Wireframe), paragraph 2 (p. 24).** Replace "Figures IX–XXXIV provide conceptual system and governance views derived from the documented requirements" with:

> Figures VIIIa–XXXIV provide the approved use-case, architecture, activity and data design views derived from the documented requirements

In the same paragraph, replace "these conceptual views do not substitute" with "these design views do not substitute".

## Table IV — User Classes and Characteristics (changes 9–11)

Table IV now names the three external system actors drawn on the right of every UCD, and describes the internal scheduler drawn in the UC-IAL-02 swimlane.

**Change 9 — lead-in sentence above Table IV (p. 26).** Replace the sentence beginning "Actor terminology follows…" with:

> Actor terminology follows the detailed use cases: WAH Central Administrator acts on behalf of WAH Management; WAH Service User includes healthcare personnel; and Participating WAH Service is the collective term for three separate external system actors, WAH4Clinic (WAH4C), WAH4Hospital (WAH4H), and WAH4PCE (External Interoperability Service). A professional designation such as doctor or nurse does not by itself confer administrative authority or permission to use another person's identity.

**Change 10 — Participating WAH Service row (pp. 26–27).** Replace both segments of the row with one row. In Word, set the row to "Allow row to break across pages = off" and delete the old "continue in the following table segment" sentence.

| User Class / Actor | Characteristics & Responsibilities |
| --- | --- |
| Participating WAH Service (External System Actors): WAH4Clinic (WAH4C), WAH4Hospital (WAH4H), WAH4PCE (External Interoperability Service) | Collective term for the three external WAH systems that interact with WAHrden. Each is modelled as a separate external system actor on the right of the UCD system boundary. WAH4Clinic (WAH4C) is the outpatient/clinic EMR. WAH4Hospital (WAH4H) is the hospital EMR. WAH4PCE (External Interoperability Service) is the EMR-to-EMR interoperability service. Each service is a supporting actor for own-profile interaction (UC-IAL-03). Each is also the primary actor that submits runtime authorization requests (UC-AGA-07) and enforces the returned Authorized or Denied decision within its own domain. Each retains responsibility for its own clinical workflows and application-specific data. Services call WAHrden over HTTPS using REST/JSON; the credentials and account-association details for each service remain to be confirmed. |

**Change 11 — Internal Automation row (p. 28).** Replace the Characteristics & Responsibilities cell with:

> Internal processing within the WAHrden system boundary. A scheduled daily job sets an eligible Active account to Inactive after 51 consecutive days without a successful login and records the change with actor type System. Internal processing also lifts a temporary authentication restriction once its 15-minute period ends, and writes append-only audit records. It is not an independently privileged user or an external use-case actor and does not imply intrusion detection or automated threat response.

## Use Case Diagram section (changes 12–13)

Insert the naming map under the heading, then replace all twelve UCD images; the only difference from the current figures is WAH4PCE.

**Change 12 — insert directly under the "Use Case Diagram" heading, above Figure VIIIa (p. 35).** Introductory note:

> The use-case tables identify each functional module by a noun-phrase name (for example, Identity & Account Lifecycle), whereas the UCDs in Figures VIIIa–VIIIl title each system boundary with a verb phrase that states the actor goals it contains (for example, Governing User Identity & Accounts). The naming map below links each pair to the same module code, submodule and use cases; the v10.4 submodule names are used identically in the tables and the diagrams.

Caption the table "Module and Submodule Naming Map" with no table number.

| Level | Code | Name in use-case tables (Module / Submodule field) | Name in UCDs (system boundary) | Use cases | Figure |
| --- | --- | --- | --- | --- | --- |
| Module 1 | IAL | Identity & Account Lifecycle | Governing User Identity & Accounts | UC-IAL-01 to UC-IAL-03 | VIIIb |
| Module 2 | ASS | Authentication & Session Security | Authenticating Users & Securing Sessions | UC-ASS-01 to UC-ASS-04 | VIIId |
| Submodule 2.1 | ACM | Authentication & Credential Management | Authentication & Credential Management | UC-ASS-01 to UC-ASS-03 | VIIIc |
| Module 3 | AGA | Access Governance & Authorization | Governing User Access & Authorizing Services | UC-AGA-01 to UC-AGA-07 | VIIIe |
| Submodule 3.1 | AMA | Access Model & Assignment | Access Model & Assignment | UC-AGA-01, UC-AGA-02 | VIIIf |
| Submodule 3.2 | ARG | Access Request Governance | Access Request Governance | UC-AGA-03 to UC-AGA-06 | VIIIg |
| Submodule 3.3 | RTA | Runtime Authorization | Runtime Authorization | UC-AGA-07 | VIIIh |
| Module 4 | FMG | Facility & Module Governance | Governing Facilities & Configuring Modules | UC-FMG-01 to UC-FMG-05 | VIIIk |
| Submodule 4.1 | FA | Facility Administration | Facility Administration | UC-FMG-01, UC-FMG-02 | VIIIi |
| Submodule 4.2 | MAG | Module Availability Governance | Module Availability Governance | UC-FMG-03 to UC-FMG-05 | VIIIj |
| Module 5 | OSO | Operational & Security Oversight | Monitoring Operations & Security | UC-OSO-01, UC-OSO-02 | VIIIl |

Add this line under the table: "UC-ASS-04 (Terminate Active Session) belongs to Module 2 directly, with Submodule = N/A. UC-IAL-01 to UC-IAL-03 and UC-OSO-01 to UC-OSO-02 likewise have no submodule."

**Change 13 — Figures VIIIa–VIIIl (pp. 35–42).** Replace every image with the v10.4 render listed in the figure-to-file map. Captions stay as they are. Four figures show the renamed actor: VIIIa, VIIIb, VIIIe and VIIIh. The 03\_3 boundary now reads "Runtime Authorization" (Team Decision 4).

## Use Case Full Description (changes 14–18)

Four of the 21 tables change; the other 17 already match their swimlanes step for step. In each changed table, only the rows below are replaced and every other row stays as it is.

**Change 14 — insert under the "Use Case Full Description" heading, above Table IX (p. 43).**

> Audit outcomes. Every use case records its result in the WAHrden audit store: completed actions as Success, refused attempts as Denied, and processing failures as Failure. Recording a refused or failed attempt never changes any governed account, access, session, facility, module or request state. The activity diagrams (Figures XII–XXXII) show where each audit record is written.

### Change 15 — Table X, UC-IAL-02 Change User Account Status (p. 47)

The swimlane keeps the review and confirmation at Steps 3.2–3.3, so EF-04 (base step 3.3) can still occur. The two alternative flows must return there instead of skipping to Step 4.0.

| ID | Replace in Condition / Action | With |
| --- | --- | --- |
| AF-01 | "WAHrden validates the requested transition and applies the resulting Active status. The flow continues at Step 4.0." | "WAHrden validates the requested transition at Step 3.1. The flow continues at Step 3.2 for review and confirmation, and the Active status is applied at Step 4.0." |
| AF-02 | "If valid, the flow continues at Step 4.0; otherwise, EF-03 applies." | "If valid, the flow continues at Step 3.2 for review and confirmation before the status is applied at Step 4.0; otherwise, EF-03 applies." |

### Change 16 — Table XI, UC-IAL-03 Update Own Profile (pp. 48–50)

Replace the fields, Main Flow steps 1.0, 1.1, 1.3, 2.1, 2.2, 3.2 and 3.3, and EF-01 below. Steps 1.2, 2.0, 3.0 and 3.1 and EF-02 to EF-05 stay unchanged.

| Field | Description |
| --- | --- |
| Description | The WAH Service User initiates own-profile maintenance through the applicable Participating WAH Service: WAH4Clinic (WAH4C), WAH4Hospital (WAH4H), or WAH4PCE (External Interoperability Service). The permitted profile information is obtained through that service's interaction with WAHrden, modified by the user, validated, and updated when permitted. |
| Supporting Actor(s) | Participating WAH Service: WAH4Clinic (WAH4C), WAH4Hospital (WAH4H), or WAH4PCE (External Interoperability Service), whichever provides the applicable profile-maintenance interaction. |
| Trigger | The WAH Service User chooses to maintain permitted own-profile information through the interface of the applicable Participating WAH Service (WAH4C, WAH4H, or WAH4PCE). |
| Preconditions | The WAH Service User has an established centralized identity and is interacting through the applicable Participating WAH Service (WAH4C, WAH4H, or WAH4PCE) in a context that permits own-profile maintenance. |

| Step | Actor / Executor | Action / Description | Data (Input / Output) |
| --- | --- | --- | --- |
| 1.0 | WAH Service User | Accesses the applicable own-profile maintenance function through the applicable Participating WAH Service (WAH4C, WAH4H, or WAH4PCE). | Input: profile-maintenance request |
| 1.1 | Participating WAH Service (WAH4C, WAH4H, or WAH4PCE) | Initiates the applicable interaction with WAHrden to obtain the WAH Service User's permitted own-profile information. | Input: applicable user/context information |
| 1.3 | Participating WAH Service (WAH4C, WAH4H, or WAH4PCE) | Presents the permitted own-profile information to the WAH Service User through its applicable interface. | Output: permitted own-profile information |
| 2.1 | WAH Service User | Submits the proposed own-profile changes through the applicable Participating WAH Service (WAH4C, WAH4H, or WAH4PCE). | Input: submitted profile changes |
| 2.2 | Participating WAH Service (WAH4C, WAH4H, or WAH4PCE) | Passes the applicable submitted profile changes to WAHrden for processing. | Input: submitted profile changes |
| 3.2 | WAHrden | Records the applicable profile-maintenance action and resulting profile state for auditability, and returns the resulting profile state to the originating Participating WAH Service (WAH4C, WAH4H, or WAH4PCE). | Output: resulting permitted own-profile information |
| 3.3 | Participating WAH Service (WAH4C, WAH4H, or WAH4PCE) | Presents the resulting profile information and successful update result to the WAH Service User. | Output: updated profile information and update result |

| ID | Name | Base Step | Executor | Condition / Response | Data (Input / Output) |
| --- | --- | --- | --- | --- | --- |
| EF-01 | Identity or Profile Unavailable | 1.2 | WAHrden | The applicable centralized user identity cannot be identified for the profile-maintenance interaction. WAHrden does not expose or modify profile information and returns an unsuccessful result to the originating Participating WAH Service (WAH4C, WAH4H, or WAH4PCE). | Input: applicable user/context information; Output: identity/profile unavailable result |

### Change 17 — Table XXII, UC-AGA-07 Authorize Service Access (pp. 82–85)

Set **Submodule** to "Runtime Authorization" (Team Decision 4), then replace the fields, Main Flow steps 1.0, 3.2 and 4.0, AF-01 and EF-01 to EF-03 below. Goal, Supporting Actor(s) (None), Assumptions, Related Use Cases and steps 1.1 to 3.1 stay unchanged.

| Field | Description |
| --- | --- |
| Description | The applicable Participating WAH Service, which is WAH4Clinic (WAH4C), WAH4Hospital (WAH4H), or WAH4PCE (External Interoperability Service), submits an authorization request for an authenticated identity attempting to access or perform a requested function/action. WAHrden establishes and evaluates the applicable authorization context and returns an authorization decision. The requesting service enforces the returned decision within its own application or service domain. |
| Primary Actor | Participating WAH Service: WAH4Clinic (WAH4C), WAH4Hospital (WAH4H), or WAH4PCE (External Interoperability Service), whichever submits the authorization request. |
| Trigger | A Participating WAH Service (WAH4C, WAH4H, or WAH4PCE) requires an authorization decision for an authenticated identity attempting to access or perform a requested function/action. |
| Preconditions | The requesting Participating WAH Service (WAH4C, WAH4H, or WAH4PCE) can submit the applicable authorization request to WAHrden. The authorization request provides or references sufficient context for WAHrden to attempt authorization evaluation; the validity and sufficiency of that context are evaluated within this use case. |
| Success Postconditions | WAHrden has evaluated the authorization request and returned a valid authorization decision to the requesting Participating WAH Service (WAH4C, WAH4H, or WAH4PCE). The decision may be Authorized or Denied, and the requesting service is responsible for enforcing the returned decision within its own domain. |
| Failure / Minimal Guarantee | When WAHrden cannot sufficiently establish or evaluate the authorization context, or cannot record an Authorized decision for auditability, it does not return an Authorized decision. The requesting Participating WAH Service (WAH4C, WAH4H, or WAH4PCE) receives the applicable Denied or non-authorizing result and must not treat the request as authorized. |

| Step | Actor / Executor | Action / Description | Data (Input / Output) |
| --- | --- | --- | --- |
| 1.0 | Participating WAH Service (WAH4C, WAH4H, or WAH4PCE) | Submits an authorization request for an authenticated identity attempting to access or perform a requested function/action. | Input: authorization request, authenticated identity context, requested function/action, and applicable contextual information |
| 3.2 | WAHrden | Returns the Authorized authorization decision to the requesting Participating WAH Service (WAH4C, WAH4H, or WAH4PCE). | Output: Authorized authorization decision |
| 4.0 | Participating WAH Service (WAH4C, WAH4H, or WAH4PCE) | Enforces the returned Authorized decision within its own application or service domain and continues the applicable interaction. | Input: Authorized decision |

| ID | Name | Base Step | Executor | Condition / Action or Response | Data (Input / Output) |
| --- | --- | --- | --- | --- | --- |
| AF-01 | Deny Service Access | 2.1–3.0 | WAHrden | The applicable facility context, facility-specific user access assignment, role or permission requirements, facility module availability, or other applicable authorization constraints are not satisfied. A Deactivated account is not authorized; an Inactive status does not by itself cause denial. WAHrden determines that the requested function/action is not authorized, records the resulting Denied decision for auditability, and returns the Denied decision to the requesting Participating WAH Service (WAH4C, WAH4H, or WAH4PCE). The requesting service enforces the denial within its own application or service domain and does not permit the requested function/action. | Input: applicable authorization context and evaluation results; Output: Denied authorization decision and audit record |
| EF-01 | Invalid or Incomplete Authorization Request | 1.1 | WAHrden | The authorization request is incomplete or invalid and does not provide sufficient information for authorization evaluation. WAHrden does not authorize the requested function/action and returns a Denied decision to the requesting Participating WAH Service (WAH4C, WAH4H, or WAH4PCE). | Input: authorization request; Output: Denied authorization decision |
| EF-02 | Authorization Identity or Context Cannot Be Established | 2.1 | WAHrden | The applicable authenticated identity or authorization context cannot be sufficiently established for authorization evaluation. WAHrden does not authorize the requested function/action and returns a Denied decision to the requesting Participating WAH Service (WAH4C, WAH4H, or WAH4PCE). | Input: authenticated identity context; Output: Denied authorization decision |
| EF-03 | Authorization Evaluation Failure | 3.0 / 3.1 | WAHrden | WAHrden cannot complete the authorization evaluation sufficiently to determine whether the requested function/action is authorized, or cannot record the Authorized decision for auditability at Step 3.1. WAHrden does not authorize the requested function/action and returns a Denied decision to the requesting Participating WAH Service (WAH4C, WAH4H, or WAH4PCE). | Input: applicable authorization context; Output: Denied authorization decision |

### Change 18 — Table XXIII, UC-FMG-01 Onboard Healthcare Facility (p. 88)

Append one sentence to EF-06, then add EF-07 after it. EF-07 formalizes the registration-failure path that the swimlane draws from the Failure / Minimal Guarantee.

| ID | Name | Base Step | Executor | Condition / Response | Data (Input / Output) |
| --- | --- | --- | --- | --- | --- |
| EF-06 | Initial Module Configuration Processing Failure | 4.1 | WAHrden | Keep the existing text and append: "The flow continues at Step 4.2, so the registered facility and the failed initial module configuration are recorded for auditability, and Step 4.3 presents the initial configuration as not established." | Unchanged |
| EF-07 | Facility Registration Processing Failure | 4.0 | WAHrden | WAHrden cannot complete registration of the confirmed healthcare facility. The proposed facility is not registered or presented as successfully registered, no initial module configuration is established, and the administrator is informed that onboarding could not be completed. | Input: confirmed facility information; Output: registration-failure result |

## C4 Diagrams section (changes 19–20)

The section grows from three levels to four: the existing Figures IX–XI get new images and a sentence each, and the new Figure XIa adds the code view.

**Change 19 — insert under the "C4 Diagrams" heading (p. 108), then replace the images of Figures IX–XI.**

> The C4 views describe WAHrden at four levels of detail, from its place in the WAH ecosystem down to the classes of its runtime authorization logic. They use the locked v10.4 stack: Next.js portals, a NestJS API service, MySQL 8.0 and a MongoDB audit store, behind Cloudflare and Apache2.

Under each figure, add its one-sentence description (captions stay as they are):

| Figure | Caption (unchanged) | Sentence under the figure |
| --- | --- | --- |
| IX | C4 System Context Diagram | WAHrden sits between three human actors and the external systems WAH4Clinic (WAH4C), WAH4Hospital (WAH4H) and WAH4PCE, with the Shared Patient Registry, DOH iHOMIS and PhilHealth shown as context only. |
| X | C4 Container Diagram | Two Next.js portals reach the NestJS Governance & PDP API Service through the Cloudflare and Apache2 edge; the service owns the MySQL 8.0 governance database and the MongoDB audit store, and participating services call it over HTTPS/REST. |
| XI | C4 Component Diagram | The NestJS service is divided into an API ingress guard and seven components, one per module or submodule (IAL, ASS, AMA, ARG, RTA/PDP, FMG, OSO/Audit). Request approval and request execution stay in separate components. |

**Change 20 — insert a new figure after Figure XI (new page 111).** Caption:

> Figure XIa. C4 Code Diagram: Runtime Authorization and Governance Request Engine

Sentence under the figure:

> The code view shows the NestJS classes behind UC-AGA-07 and the request workflow: PolicyDecisionPointController, RuntimeAuthorizationService, AuthorizationContext, FacilityScopeEvaluator, ModuleAvailabilityEvaluator, GovernanceRequestWorkflowService, AccountInactivityScheduler and AuditTrailService. Evaluation is fail-closed, and approving a request never calls the services that apply access or module changes. It is derived from the approved v10.4 design, not from an implemented codebase.

## Activity Diagrams section (change 21)

The 21 captions (Figures XII–XXXII) stay exactly as they are; only the images change, and the section gains one paragraph explaining the swimlane notation.

**Change 21 — insert under the "Activity Diagrams" heading, above "Access Governance and Authorization" (p. 111), then replace all 21 images.**

> Each activity diagram traces one use case from its full description, using the same step numbers and the same alternative (AF) and exception (EF) flow identifiers. Every diagram has three swimlanes: the primary actor; the WAHrden System (NestJS API); and Database / Audit (MySQL / MongoDB), which shows each MySQL read or write and each MongoDB audit record. UC-IAL-03 and UC-AGA-07 add a Participating WAH Service lane (WAH4C, WAH4H or WAH4PCE). An exception that ends the flow stops with an end marker; an exception that allows correction loops back to the step being corrected. Approving a governed request (UC-AGA-04, UC-AGA-06 and UC-FMG-05) changes only the request status; the change itself is applied separately through UC-IAL-01, UC-AGA-02 or UC-FMG-03.

The new images carry three behaviours that the matching tables now state (change register rows 15, 17 and 18): the review step kept in UC-IAL-02, the fail-closed audit check in UC-AGA-07, and EF-07 in UC-FMG-01.

## Conclusion and Appendix C (changes 22–25)

These edits remove the last statements that the technology, database and code view are still undecided.

**Change 22 — Conclusion, paragraph 2 (p. 132).** Replace "Subsequent work requires confirmation of current WAH procedures, technology and integration choices, and design artifacts, followed by evidence-based prototype assessment." with:

> Subsequent work requires confirmation of current WAH procedures and of the integration details for each participating service, followed by evidence-based assessment of the prototype built on the selected Next.js, NestJS, MySQL 8.0 and MongoDB stack.

**Change 23 — Appendix C, item 2 Architectural Design (p. 149).** Replace the two sentences from "The conceptual diagrams in Figures IX–XXXIV" to "are not treated as finalized selections." with:

> The design diagrams in Figures VIIIa–XXXIV form the approved v10.4 baseline for review. The team selected Next.js for the portals, NestJS for the API service, MySQL 8.0 for governance data and MongoDB for the audit store; PostgreSQL, considered earlier, is not used. Integration protocols with each participating service remain subject to coordination with WAH.

**Change 24 — Appendix C, item 3 Implementation (Coding) (p. 149).** Replace the two sentences from "The paper does not establish an implemented authentication engine" to "inferred from a possible technology stack." with:

> The paper does not establish an implemented authentication engine. The C4 code view (Figure XIa) is derived from the approved v10.4 detailed design and will be revised wherever the implementation differs.

**Change 25 — Appendix C, Sprint Structure items 1 and 2 (p. 150).**

- Sprint 1: replace "Focuses on the core database design and the establishment of the centralized authentication and session management gateway." with "Focuses on implementing the MySQL 8.0 governance schema (Figures XXXIIIa–XXXIIIc) and the centralized authentication and session management gateway."
- Sprint 2: replace "The model preserves facility-specific access without prescribing an unconfirmed physical multi-tenant database architecture." with "The schema keeps facility-specific access in one shared MySQL database, with every role assignment, permission override and module setting keyed to its facility, so access in one facility never grants access in another."

## Appendix E and Appendix G (changes 26–30)

Appendix G changes the most: its ERDs are now physical diagrams of the 19-table MySQL 8.0 schema, it gains a unified ERD, and its closing paragraph about the missing code view is deleted.

**Change 26 — Appendix E (p. 152).** In the lead-in, replace "Identified gaps—such as administrator-assignment detail, session validation/expiration, and report export—require reconciliation before requirements baseline approval." with:

> Two gaps, session validation/expiration and report export, have no separate detailed use case and require reconciliation before requirements baseline approval. Facility Administrator assignment is covered by UC-AGA-02, which assigns a Facility\_Admin-scope role to a user in a specific facility.

In Table XXXI, row REQ-03, replace the Associated Use Case cell "UC-FMG-01–02; PB-009 detail gap." with "UC-FMG-01–02; UC-AGA-02 (Facility Administrator assignment)."

**Change 27 — Appendix G lead-in (p. 155).** Replace the whole paragraph with:

> Figures XXXIIIa–XXXIV present the data and summary activity views of the v10.4 design. Figures XXXIIIa–XXXIIIc are physical entity–relationship diagrams of the MySQL 8.0 governance schema in crow's-foot notation, with tables, primary and foreign keys and cardinalities; audit records are kept separately in a MongoDB collection. Clinical records remain outside this data boundary. They are approved design views, not as-built diagrams or evidence of implementation. The C4 views are presented in the C4 Diagrams section (Figures IX–XIa).

**Change 28 — Figures XXXIIIa and XXXIIIb (pp. 156–157).** Replace both images and use these captions and notes:

| Figure | New caption | New note under the figure |
| --- | --- | --- |
| XXXIIIa | Figure XXXIIIa. Entity–Relationship Diagram: Access and Module Governance | Shows facilities, service modules, roles, permissions and their links, facility module availability, and the user's facility assignments, role assignments and Grant/Revoke permission overrides. A user's effective permissions in a facility are the role's permissions plus Grants minus Revokes for that facility's assignment only. Facility module availability is held separately from user access. |
| XXXIIIb | Figure XXXIIIb. Entity–Relationship Diagram: Lifecycle and Requests | Shows users with their professional profiles (designation, employer, accreditation number, PRC number), sessions and application account associations, and governance requests with their onboarding, access-change and module-change details. An approved request records the decision only; the change is applied by a separate action that may cite the request. The MongoDB audit\_logs collection receives records from every use case. No patient record or credential-storage design is included. |

**Change 29 — insert a new figure after Figure XXXIIIb (new page 158).** Caption and note:

> Figure XXXIIIc. Unified Entity–Relationship Diagram (MySQL 8.0 Schema)
>
> The unified view combines Figures XXXIIIa and XXXIIIb into the complete 19-table governance schema with all keys and relationships, plus the MongoDB audit collection. The MySQL DDL (WAHrden\_Schema\_v10.4.sql) and the MongoDB validator script (WAHrden\_Audit\_MongoDB\_v10.4.js) are generated from the same definition, so the figures and the scripts match.

**Change 30 — Figure XXXIV (p. 158, now p. 159).** Replace the image. Keep the note paragraph that begins "This summary follows UC-AGA-05, UC-AGA-06, and UC-AGA-02", and append:

> The diagram adds a Facility Administrator lane and shows the three phases (request, decision and separate execution) as highlighted steps.

Delete the last paragraph of the appendix, from "A C4 code-level diagram is not established by the supplied paper." to "would misrepresent the project stage." Figure XIa now provides the code view.

## Figure-to-file map and what stays unchanged

All 41 figures are in WAHrden\_v10.4\_Final\_Figures.zip, named by figure number. Each comes as .puml source, .png (paste into Word) and .svg.

| Paper figures | Folder in the zip | File names | Notes |
| --- | --- | --- | --- |
| VIIIa–VIIIl | 01\_Use\_Case\_Diagrams | Figure\_VIIIa\_00\_High\_Level\_WAHrden … Figure\_VIIIl\_05\_Operational\_Security\_Oversight | WAH4PCE in VIIIa, VIIIb, VIIIe and VIIIh |
| IX, X, XI, XIa | 02\_C4 | Figure\_IX\_C4\_System\_Context, Figure\_X\_C4\_Container, Figure\_XI\_C4\_Component, Figure\_XIa\_C4\_Code | XIa is new |
| XII–XXXII | 03\_Activity\_Diagrams | Figure\_XII\_UC-AGA-01 … Figure\_XXXII\_UC-OSO-02 | Same order as the paper |
| XXXIIIa, XXXIIIb, XXXIIIc, XXXIV | 04\_Appendix\_G | Figure\_XXXIIIa\_ERD\_…, Figure\_XXXIIIb\_ERD\_…, Figure\_XXXIIIc\_ERD\_Unified, Figure\_XXXIV\_Proposed\_Activity\_… | XXXIIIc is new |
| — | 05\_Database\_Scripts | WAHrden\_Schema\_v10.4.sql, WAHrden\_Audit\_MongoDB\_v10.4.js | Referenced by Figure XXXIIIc; not pasted into the paper |

For the large diagrams (Figures XVIII, XXIII, XXVII and XXXIIIc), paste the .png at full page width, or rotate the page to landscape.

**Left unchanged on purpose:**

- The 17 other use-case tables (IX, XII–XXI, XXIV–XXIX): checked against WAHrden\_UCDFD\_v10.4 and their swimlanes; every step, AF and EF matches.
- The current-system section (pp. 11–15), which describes WAH's existing Laravel/MySQL environment.
- Table and figure numbering, apart from the lettered XIa and XXXIIIc.
- The order of the Figure VIII series. Submodules still come before their module for Modules 2 and 4; reordering was raised in Step 1 but not decided.

**Still to update outside the paper:** WAHrden\_UCDFD\_v10.4 itself needs the same table edits (changes 15–18) on its Tables 2, 3, 14 and 15, so the two documents stay identical.
