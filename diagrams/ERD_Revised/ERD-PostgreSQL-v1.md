# WAHrden PostgreSQL ERD - Review Draft

**Phase:** Backend design review  
**Status:** Draft for product and engineering review  
**Scope:** Central identity, facility-scoped access governance, service authorization, SSO client registration and access governance. Session state and audit/event storage are outside this PostgreSQL ERD. WAHrden is the governance/decision layer; WAH services enforce decisions in their own applications.

```mermaid
erDiagram
  USERS ||--o{ USER_FACILITIES : belongs_to
  FACILITIES ||--o{ USER_FACILITIES : associates
  USER_FACILITIES ||--o{ ACCESS_ASSIGNMENTS : receives
  ROLES ||--o{ ACCESS_ASSIGNMENTS : assigned
  ROLES ||--o{ ROLE_PERMISSIONS : grants
  PERMISSIONS ||--o{ ROLE_PERMISSIONS : included_in
  ACCESS_ASSIGNMENTS ||--o{ ASSIGNMENT_PERMISSIONS : adds
  PERMISSIONS ||--o{ ASSIGNMENT_PERMISSIONS : granted_directly
  MODULES ||--o{ PERMISSIONS : scopes
  FACILITIES ||--o{ FACILITY_MODULES : enables
  MODULES ||--o{ FACILITY_MODULES : available_at
  USERS ||--o{ ACCESS_REQUESTS : submits
  FACILITIES ||--o{ ACCESS_REQUESTS : scopes
  USERS ||--o{ ACCESS_REQUESTS : reviews
  ACCESS_REQUESTS ||--|{ ACCESS_REQUEST_ITEMS : contains

  USERS {
    uuid id PK
    text email UK
    text display_name
    text password_hash "nullable for federated-only accounts"
    account_status status
    timestamptz created_at
    timestamptz updated_at
    timestamptz disabled_at
  }
  FACILITIES {
    uuid id PK
    text code UK
    text name
    text facility_type
    facility_status status
    timestamptz created_at
    timestamptz updated_at
  }
  USER_FACILITIES {
    uuid id PK
    uuid user_id FK
    uuid facility_id FK
    boolean active
    timestamptz created_at
    timestamptz ended_at
  }
  ROLES {
    uuid id PK
    text code UK
    text name
    role_scope scope "GLOBAL or FACILITY"
    boolean active
  }
  MODULES {
    uuid id PK
    text code UK
    text name
    text service_domain
    boolean active
  }
  PERMISSIONS {
    uuid id PK
    text code UK
    text name
    text action
    uuid module_id FK
    boolean active
  }
  ROLE_PERMISSIONS {
    uuid role_id PK,FK
    uuid permission_id PK,FK
  }
  ACCESS_ASSIGNMENTS {
    uuid id PK
    uuid user_facility_id FK
    uuid role_id FK
    assignment_status status
    timestamptz valid_from
    timestamptz valid_until
    timestamptz created_at
  }
  ASSIGNMENT_PERMISSIONS {
    uuid assignment_id PK,FK
    uuid permission_id PK,FK
  }
  FACILITY_MODULES {
    uuid facility_id PK,FK
    uuid module_id PK,FK
    availability_status status
    timestamptz changed_at
    uuid changed_by FK
  }
  SERVICE_CLIENTS {
    uuid id PK
    text client_id UK
    text name
    text client_secret_hash "nullable for public PKCE clients"
    text protocol "OIDC initially; SAML may be added"
    text redirect_uris "registered allowlist; consider child table"
    boolean active
    timestamptz created_at
  }
  ACCESS_REQUESTS {
    uuid id PK
    uuid facility_id FK
    uuid requested_by FK
    uuid reviewed_by FK
    request_status status
    text reason
    timestamptz submitted_at
    timestamptz reviewed_at
    text reviewer_note
  }
  ACCESS_REQUEST_ITEMS {
    uuid id PK
    uuid request_id FK
    request_action action "ADD, CHANGE, REMOVE"
    jsonb proposed_change
    jsonb approved_change
    timestamptz applied_at
    uuid applied_by FK
  }
```

## Relationship and workflow rules

- A person's facility affiliations are separate rows. Each access assignment attaches to one affiliation, so permissions do not implicitly carry between facilities.
- Role permissions define the standard RBAC bundle. Assignment permissions are optional explicit grants for exceptions; do not use them to silently weaken a role. If exception denials are needed, add an explicit deny model and precedence rules before implementation.
- Authorization requires an active user, active facility affiliation and assignment, active module, enabled facility-module pair, a valid session assertion from the configured SSO authority, a registered client, and matching permission. WAHrden does not persist session state or tokens. The participating service remains responsible for enforcing the returned decision.
- Facility Administrators submit proposed changes only. WAH Management reviews the request; approval records a decision but does not itself mutate access. A separate application step records `applied_by` and `applied_at`.
- `ACCESS_REQUEST_ITEMS.proposed_change` is structured JSON for a draft. Before production, replace with typed columns or constrained JSON schema once requestable operations are fixed. Keep the request envelope and each requested change separately so a multi-user request can be reviewed per item.
- Application logs and event auditing are intentionally omitted from this PostgreSQL ERD. They can be designed as a separate MongoDB-backed component in a later phase.

## Assumptions needing review

1. **SSO/session authority:** OIDC is the proposed initial integration because the exact method is still open. WAHrden stores no session rows, session identifiers, bearer tokens, or refresh tokens. Participating services validate signed assertions or call the configured identity/session authority. Administrative session termination must be handled by that authority; self-contained tokens may remain usable until expiry unless revocation/introspection is supported. Confirm the intended IdP/protocol and termination behavior before implementation.
2. **Audit storage:** Application logs and event auditing are out of scope for this PostgreSQL ERD and will be designed separately, with MongoDB identified as the later storage target.
3. **Request shape:** The draft permits multiple request items per request and partial approval/application. Confirm whether the product allows mixed decisions or requires one decision for the entire request.
4. **Role boundaries:** Global management roles and facility-scoped roles are represented by `roles.scope`; enforce that facility-admin operations are always constrained to the requester's active facility affiliation.
5. **Diagram scope:** MFA, password recovery, external identity links, refresh token rotation, service secrets rotation, and formal report/export jobs are not modeled pending scope and integration decisions.

## PostgreSQL implementation notes

Use `uuid` primary keys, `timestamptz` in UTC, `jsonb` only for evolving request details, and database enums or checked text values for statuses. Add indexes for foreign keys and `(facility_id, status, submitted_at)` on requests. Enforce uniqueness for active user-facility affiliations and role assignments with partial unique indexes if historical rows are retained.
