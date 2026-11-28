# WAHrden UCDFD v10.4 — Amendments to Match the Final Diagrams

15 October 2026

WAHrden_UCDFD_v10.4 needs the same four table edits as the Final Paper so that both documents stay identical and match the activity swimlane diagrams. Only the rows listed below change; every other row of every table stays as it is. The other 17 use-case tables already match their swimlanes step for step.

Naming used in the amended rows: the interoperability service is **WAH4PCE (External Interoperability Service)**; WAH4PC and WAH4P are retired names.

## Amended use-case tables

Four of the 21 tables change; the other 17 already match their swimlanes step for step. In each changed table, only the rows below are replaced and every other row stays as it is.

**General note — add before Table 1 of the UCDFD (and above Table IX of the Final Paper).**

> Audit outcomes. Every use case records its result in the WAHrden audit store: completed actions as Success, refused attempts as Denied, and processing failures as Failure. Recording a refused or failed attempt never changes any governed account, access, session, facility, module or request state. The activity diagrams (Figures XII–XXXII) show where each audit record is written.

### UCDFD Table 2 (Final Paper Table X) — UC-IAL-02 Change User Account Status

The swimlane keeps the review and confirmation at Steps 3.2–3.3, so EF-04 (base step 3.3) can still occur. The two alternative flows must return there instead of skipping to Step 4.0.

| ID | Replace in Condition / Action | With |
| --- | --- | --- |
| AF-01 | "WAHrden validates the requested transition and applies the resulting Active status. The flow continues at Step 4.0." | "WAHrden validates the requested transition at Step 3.1. The flow continues at Step 3.2 for review and confirmation, and the Active status is applied at Step 4.0." |
| AF-02 | "If valid, the flow continues at Step 4.0; otherwise, EF-03 applies." | "If valid, the flow continues at Step 3.2 for review and confirmation before the status is applied at Step 4.0; otherwise, EF-03 applies." |

### UCDFD Table 3 (Final Paper Table XI) — UC-IAL-03 Update Own Profile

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

### UCDFD Table 14 (Final Paper Table XXII) — UC-AGA-07 Authorize Service Access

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

### UCDFD Table 15 (Final Paper Table XXIII) — UC-FMG-01 Onboard Healthcare Facility

Append one sentence to EF-06, then add EF-07 after it. EF-07 formalizes the registration-failure path that the swimlane draws from the Failure / Minimal Guarantee.

| ID | Name | Base Step | Executor | Condition / Response | Data (Input / Output) |
| --- | --- | --- | --- | --- | --- |
| EF-06 | Initial Module Configuration Processing Failure | 4.1 | WAHrden | Keep the existing text and append: "The flow continues at Step 4.2, so the registered facility and the failed initial module configuration are recorded for auditability, and Step 4.3 presents the initial configuration as not established." | Unchanged |
| EF-07 | Facility Registration Processing Failure | 4.0 | WAHrden | WAHrden cannot complete registration of the confirmed healthcare facility. The proposed facility is not registered or presented as successfully registered, no initial module configuration is established, and the administrator is informed that onboarding could not be completed. | Input: confirmed facility information; Output: registration-failure result |

