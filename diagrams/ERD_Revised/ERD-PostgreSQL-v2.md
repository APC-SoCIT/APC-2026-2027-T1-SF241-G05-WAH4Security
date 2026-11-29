# WAHrden PostgreSQL ERD - Revised Draft (v2)

**Phase:** Backend design review
**Status:** Revised draft following enterprise IAM comparison (Microsoft Entra ID, Google Workspace)
**Scope:** Central identity, facility-scoped access governance, service authorization, SSO client registration, session governance, access request workflow, and the durable hooks needed for audit. Event and log storage remains a separate MongoDB-backed component; this ERD adds the transactional outbox that feeds it.

> Tables marked **[Option A]** are needed only if WAHrden itself is the identity provider. Tables marked **[Option B]** are needed only if an external identity provider (e.g., Keycloak, Entra ID) authenticates users. Everything else applies to both options. See *Decisions needed*.

```mermaid
erDiagram
  USERS ||--o{ USER_FACILITIES : affiliated_with
  FACILITIES ||--o{ USER_FACILITIES : has_members
  FACILITIES |o--o{ FACILITIES : parent_of
  USERS ||--o| USER_CREDENTIALS : authenticates_with
  USERS ||--o{ USER_IDENTITIES : federated_as
  USERS ||--o{ USER_SESSIONS : signs_in
  FACILITIES |o--o{ USER_SESSIONS : active_context
  USER_SESSIONS ||--o{ REFRESH_TOKENS : issues

  USER_FACILITIES ||--o{ ACCESS_ASSIGNMENTS : receives
  USERS ||--o{ GLOBAL_ROLE_ASSIGNMENTS : holds
  ROLES ||--o{ ACCESS_ASSIGNMENTS : assigned_at_facility
  ROLES ||--o{ GLOBAL_ROLE_ASSIGNMENTS : assigned_globally
  ROLES ||--o{ ROLE_PERMISSIONS : grants
  PERMISSIONS ||--o{ ROLE_PERMISSIONS : included_in
  ACCESS_ASSIGNMENTS ||--o{ ASSIGNMENT_PERMISSIONS : adds
  PERMISSIONS ||--o{ ASSIGNMENT_PERMISSIONS : granted_directly
  MODULES ||--o{ PERMISSIONS : scopes

  FACILITIES ||--o{ FACILITY_MODULES : enables
  MODULES ||--o{ FACILITY_MODULES : available_at
  FACILITY_MODULES ||--o{ FACILITY_MODULE_HISTORY : changes

  MODULES ||--o{ SERVICE_CLIENTS : served_by
  SERVICE_CLIENTS ||--|{ CLIENT_REDIRECT_URIS : allows
  SERVICE_CLIENTS ||--o{ CLIENT_SECRETS : authenticates_with

  FACILITIES |o--o{ SESSION_POLICIES : scoped_to
  ROLES |o--o{ SESSION_POLICIES : scoped_to

  USER_FACILITIES ||--o{ BREAK_GLASS_GRANTS : invokes
  MODULES ||--o{ BREAK_GLASS_GRANTS : covers

  FACILITIES ||--o{ ACCESS_REQUESTS : scopes
  USERS ||--o{ ACCESS_REQUESTS : submits
  ACCESS_REQUESTS ||--|{ ACCESS_REQUEST_ITEMS : contains
  USERS |o--o{ ACCESS_REQUEST_ITEMS : targets
  ROLES |o--o{ ACCESS_REQUEST_ITEMS : proposes_role
  PERMISSIONS |o--o{ ACCESS_REQUEST_ITEMS : proposes_permission
  ACCESS_ASSIGNMENTS |o--o{ ACCESS_REQUEST_ITEMS : changes_or_removes
  ACCESS_REQUEST_ITEMS |o--o{ ACCESS_ASSIGNMENTS : produced
  ACCESS_REQUEST_ITEMS |o--o{ GLOBAL_ROLE_ASSIGNMENTS : produced
  ACCESS_REQUEST_ITEMS |o--o{ ASSIGNMENT_PERMISSIONS : produced

  USERS {
    uuid id PK
    citext email UK
    text display_name
    account_status status "PENDING, ACTIVE, SUSPENDED, DISABLED"
    timestamptz sessions_valid_after "tokens issued earlier are rejected"
    timestamptz created_at
    timestamptz updated_at
    timestamptz disabled_at
    uuid disabled_by FK
  }
  USER_CREDENTIALS {
    uuid user_id PK,FK "[Option A]"
    text password_hash "argon2id or bcrypt"
    timestamptz password_changed_at
    int failed_attempts
    timestamptz locked_until
  }
  USER_IDENTITIES {
    uuid id PK "[Option B]"
    uuid user_id FK
    text provider "issuer URL of the IdP"
    text subject "IdP sub claim; UK with provider"
    timestamptz linked_at
    timestamptz last_login_at
  }
  USER_SESSIONS {
    uuid id PK "[Option A]; may live in Redis instead"
    uuid user_id FK
    uuid active_facility_id FK "facility the session acts in"
    timestamptz created_at
    timestamptz last_seen_at
    timestamptz idle_expires_at
    timestamptz absolute_expires_at
    timestamptz revoked_at
    uuid revoked_by FK
    text revoke_reason
  }
  REFRESH_TOKENS {
    uuid id PK "[Option A]"
    uuid session_id FK
    uuid client_id FK
    text token_hash UK "never store raw tokens"
    uuid rotated_from FK "rotation chain; reuse = revoke family"
    timestamptz issued_at
    timestamptz expires_at
    timestamptz revoked_at
  }
  SESSION_POLICIES {
    uuid id PK
    policy_scope scope "GLOBAL, FACILITY, ROLE"
    uuid facility_id FK "nullable"
    uuid role_id FK "nullable"
    int idle_timeout_minutes
    int absolute_timeout_minutes
    boolean mfa_required
    boolean active
  }
  FACILITIES {
    uuid id PK
    text code UK
    text name
    text facility_type
    uuid parent_facility_id FK "nullable; pending confirmation"
    facility_status status
    timestamptz created_at
    timestamptz updated_at
  }
  USER_FACILITIES {
    uuid id PK
    uuid user_id FK
    uuid facility_id FK
    affiliation_status status "ACTIVE, ENDED"
    timestamptz sessions_valid_after "facility-only termination"
    timestamptz started_at
    timestamptz ended_at
    uuid ended_by FK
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
    uuid role_id FK "role.scope must be FACILITY"
    timestamptz valid_from
    timestamptz valid_until "nullable = open-ended"
    uuid granted_by FK
    uuid source_request_item_id FK
    timestamptz revoked_at
    uuid revoked_by FK
    timestamptz last_reviewed_at
    timestamptz created_at
  }
  GLOBAL_ROLE_ASSIGNMENTS {
    uuid id PK
    uuid user_id FK
    uuid role_id FK "role.scope must be GLOBAL"
    timestamptz valid_from
    timestamptz valid_until
    uuid granted_by FK
    uuid source_request_item_id FK
    timestamptz revoked_at
    uuid revoked_by FK
    timestamptz last_reviewed_at
    timestamptz created_at
  }
  ASSIGNMENT_PERMISSIONS {
    uuid id PK
    uuid assignment_id FK
    uuid permission_id FK
    text reason
    timestamptz valid_until "required"
    uuid granted_by FK
    uuid source_request_item_id FK
    timestamptz revoked_at
    uuid revoked_by FK
  }
  FACILITY_MODULES {
    uuid facility_id PK,FK
    uuid module_id PK,FK
    availability_status status
    timestamptz changed_at
    uuid changed_by FK
  }
  FACILITY_MODULE_HISTORY {
    bigint id PK
    uuid facility_id FK
    uuid module_id FK
    availability_status old_status
    availability_status new_status
    timestamptz changed_at
    uuid changed_by FK
  }
  SERVICE_CLIENTS {
    uuid id PK
    text client_id UK
    text name
    uuid module_id FK "client acts only for this module"
    client_type type "CONFIDENTIAL or PUBLIC (PKCE)"
    text protocol "OIDC initially; SAML may be added"
    text_array grant_types
    text_array allowed_scopes
    boolean active
    timestamptz created_at
  }
  CLIENT_REDIRECT_URIS {
    uuid id PK
    uuid client_id FK
    text uri "exact match only"
    uri_type type "REDIRECT or POST_LOGOUT"
  }
  CLIENT_SECRETS {
    uuid id PK
    uuid client_id FK
    text secret_hash
    timestamptz created_at
    timestamptz expires_at
    timestamptz revoked_at
  }
  BREAK_GLASS_GRANTS {
    uuid id PK
    uuid user_facility_id FK
    uuid module_id FK
    text justification
    timestamptz started_at
    timestamptz expires_at "short, e.g. hours"
    uuid reviewed_by FK
    timestamptz reviewed_at
    review_outcome outcome "APPROPRIATE, INAPPROPRIATE"
  }
  ACCESS_REQUESTS {
    uuid id PK
    uuid facility_id FK
    uuid requested_by FK
    request_status status "DRAFT, SUBMITTED, IN_REVIEW, CLOSED, CANCELLED, EXPIRED"
    text reason
    timestamptz submitted_at
    timestamptz expires_at
    timestamptz closed_at
  }
  ACCESS_REQUEST_ITEMS {
    uuid id PK
    uuid request_id FK
    request_action action "CREATE_USER, ADD_ROLE, CHANGE_ROLE, REMOVE_ROLE, ADD_PERMISSION, REMOVE_PERMISSION"
    uuid target_user_id FK "null only for CREATE_USER"
    citext proposed_email "CREATE_USER only"
    uuid role_id FK
    uuid permission_id FK
    uuid target_assignment_id FK "CHANGE or REMOVE"
    timestamptz proposed_valid_from
    timestamptz proposed_valid_until
    jsonb details "remaining free-form context only"
    item_status status "PENDING, APPROVED, REJECTED, APPLIED, FAILED"
    uuid reviewed_by FK
    timestamptz reviewed_at
    text reviewer_note
    uuid applied_by FK
    timestamptz applied_at
  }
  OUTBOX_EVENTS {
    bigint id PK
    text aggregate_type "e.g. ACCESS_ASSIGNMENT"
    uuid aggregate_id
    text event_type "e.g. ASSIGNMENT_REVOKED"
    uuid actor_user_id FK
    jsonb payload
    timestamptz occurred_at
    timestamptz published_at "null until relayed to MongoDB"
  }
```

`OUTBOX_EVENTS` deliberately has no drawn relationships: it references many aggregate types by `(aggregate_type, aggregate_id)`.

## What changed from v1

| Area | v1 | v2 | Why |
|---|---|---|---|
| Credentials | `password_hash` on `USERS` | `USER_CREDENTIALS` [A] or `USER_IDENTITIES` [B] | Separate identity from credentials; support federated accounts |
| Sessions | Not modelled | `sessions_valid_after` on users and affiliations; `USER_SESSIONS`, `REFRESH_TOKENS` [A]; `SESSION_POLICIES` | Requirement 1: timeout, logout, admin termination |
| Active facility | Not modelled | `USER_SESSIONS.active_facility_id` (or a token claim under B) | A session acts at one facility at a time |
| Global roles | Could not be assigned | `GLOBAL_ROLE_ASSIGNMENTS` | WAH Management roles need no facility affiliation |
| Provenance | None | `granted_by`, `source_request_item_id`, `revoked_*` on all grants | Answer "why does this person have access?" |
| Duplicate state | `active` + `ended_at`; `status` + `valid_until` | One status or date set per table | Prevent contradictory rows |
| Direct grants | Composite PK, no expiry | Own id, required `valid_until`, `reason` | Limit permission sprawl |
| Facility hierarchy | Flat | Optional `parent_facility_id` | Pending client confirmation |
| Module history | Overwritten | `FACILITY_MODULE_HISTORY` | Point-in-time reports |
| Service clients | Orphan; text `redirect_uris`; one secret | `module_id`; `CLIENT_REDIRECT_URIS`; `CLIENT_SECRETS`; grant types, scopes | Requirement 5 client check; secret rotation; logout redirects |
| Break-glass | Not modelled | `BREAK_GLASS_GRANTS` | Clinical emergency access with after-the-fact review |
| Request items | JSON `proposed_change` / `approved_change`; envelope-only review | Typed targets; per-item status, reviewer, application | Validation, indexing, partial approval |
| Request lifecycle | Single status | `CANCELLED`, `EXPIRED`, `expires_at` | Stale requests are not applied |
| Audit | Out of scope | `OUTBOX_EVENTS` | Events written in the same transaction as the change |

## Relationship and workflow rules

- A person's facility affiliations are separate rows. Facility-scoped assignments attach to one affiliation, so permissions never carry between facilities. Global roles attach to the user through `GLOBAL_ROLE_ASSIGNMENTS`.
- Role permissions are the standard RBAC bundle. Direct permission grants are time-limited exceptions that must reference an approved request item. There is no deny model; if one is needed, define precedence before implementation.
- **Authorization decision** for (user, facility, module, permission, client) is ALLOW only if all hold:
  1. user `status = ACTIVE`, and the token was issued after `users.sessions_valid_after`;
  2. affiliation is `ACTIVE` at the session's active facility, and the token was issued after `user_facilities.sessions_valid_after`;
  3. module is active and the `FACILITY_MODULES` pair is enabled;
  4. the calling client is active and its `module_id` matches the module;
  5. the permission belongs to the module and appears in `v_effective_permissions` (role bundle, unexpired direct grant, or active break-glass grant);
  6. the session satisfies the applicable `SESSION_POLICIES` (timeouts, MFA).
  The response includes a `decision_id` that the participating service logs with its own enforcement record. The service remains responsible for enforcing the decision.
- Facility Administrators submit requests only for their own active facility. WAH Management reviews each item. Approval records a decision; a separate apply step creates or revokes the grant, sets `applied_by` and `applied_at`, and writes the grant's `source_request_item_id`.
- The reviewer must differ from the requester. Whether the approver may also apply is an open decision.
- Every state change to a governed table writes an `OUTBOX_EVENTS` row in the same transaction. A relay publishes it to MongoDB and sets `published_at`.
- Break-glass grants take effect immediately, expire automatically, and must be reviewed by WAH Management after the fact.

## PostgreSQL implementation notes

Use `uuid` primary keys (UUIDv7 recommended for index locality), `timestamptz` in UTC, `citext` for emails, and database enums or checked text for statuses. `text_array` above means `text[]` (Mermaid does not accept brackets in types).

Key constraints and indexes:

```sql
-- One active affiliation per user and facility
CREATE UNIQUE INDEX uq_user_facility_active
  ON user_facilities (user_id, facility_id) WHERE status = 'ACTIVE';

-- One live assignment per affiliation and role
CREATE UNIQUE INDEX uq_assignment_live
  ON access_assignments (user_facility_id, role_id) WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX uq_global_assignment_live
  ON global_role_assignments (user_id, role_id) WHERE revoked_at IS NULL;

-- Federated identity is unique per provider
ALTER TABLE user_identities ADD CONSTRAINT uq_identity UNIQUE (provider, subject);

-- Request item targets match the action
ALTER TABLE access_request_items
  ADD CONSTRAINT ck_item_target CHECK (
    (action = 'CREATE_USER' AND target_user_id IS NULL AND proposed_email IS NOT NULL)
    OR (action <> 'CREATE_USER' AND target_user_id IS NOT NULL));

-- Session policy scope matches its foreign keys
ALTER TABLE session_policies ADD CONSTRAINT ck_policy_scope CHECK (
  (scope = 'GLOBAL'   AND facility_id IS NULL     AND role_id IS NULL) OR
  (scope = 'FACILITY' AND facility_id IS NOT NULL AND role_id IS NULL) OR
  (scope = 'ROLE'     AND role_id IS NOT NULL));

-- Request queue and per-user lookups
CREATE INDEX ix_requests_queue ON access_requests (facility_id, status, submitted_at);
CREATE INDEX ix_items_target   ON access_request_items (target_user_id, status);
CREATE INDEX ix_outbox_unpublished ON outbox_events (occurred_at) WHERE published_at IS NULL;
```

Rules that need a trigger or the service layer (cross-table checks):

- `access_assignments.role_id` must reference a `FACILITY` role; `global_role_assignments.role_id` a `GLOBAL` role.
- `access_requests.reviewed_by` / item `reviewed_by` must differ from `access_requests.requested_by`, and must hold a WAH Management global role.
- `requested_by` must hold a Facility Administrator assignment at `access_requests.facility_id`.
- `target_user_id` must have an active affiliation at the request's facility (except `CREATE_USER`).
- Writes to `facility_modules` insert a `facility_module_history` row.

`v_effective_permissions` (view, or materialized view refreshed on change): one row per (user_id, facility_id, permission_id, source) built from live role assignments × role permissions, unexpired direct grants, and active break-glass grants, filtered by active module and enabled facility-module pair. Global roles contribute rows for every facility, or for none, depending on the decision below.

## Decisions needed

1. **Identity provider:** WAHrden as the IdP (Option A) or an external IdP (Option B). This decides which marked tables are built.
2. **Global role reach:** do global roles (WAH Management) grant module permissions at every facility, or only administrative permissions in WAHrden itself?
3. **Request decisions:** may one request mix approved and rejected items? v2 supports it; the envelope status is derived from its items.
4. **Approver vs applier:** may the same WAH Management user approve and apply an item?
5. **Facility hierarchy:** are facilities grouped into regions or networks that need inherited administration?
6. **Break-glass scope:** which modules allow emergency access, maximum duration, and review deadline.
7. **Audit retention** period and tamper-evidence requirement for the MongoDB component.

## Not modelled (later phases)

Groups as assignment targets, periodic access-review campaigns, conditional access beyond session policies (device, network, risk), MFA factor enrollment tables, password recovery, SCIM provisioning, and report/export jobs.
