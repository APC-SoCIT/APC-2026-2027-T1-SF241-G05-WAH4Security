"""Single source of truth for WAHrden v10.4 schema.
Emits: WAHrden_ERD_Master.puml, Figure_XXXIIIa_..., Figure_XXXIIIb_..., WAHrden_Schema_v10.4.sql
"""
import os, sys, textwrap

OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)

ID = "BIGINT UNSIGNED"
SVC3 = "ENUM('WAH4C','WAH4H','WAH4PCE')"
CAT = "ENUM('FACILITY_USER_ONBOARDING','FACILITY_USER_ACCESS_CHANGE','FACILITY_MODULE_CHANGE')"


def C(name, typ, null=False, pk=False, uk=False, auto=False, tag=None,
      default=None, onupdate=False, comment=None):
    return dict(kind="col", name=name, type=typ, null=null, pk=pk, uk=uk, auto=auto,
                tag=tag, default=default, onupdate=onupdate, comment=comment)


def G(label):
    return dict(kind="group", label=label)


TABLES = {}
ORDER = []


def T(name, cols, pk=None, uks=(), idx=(), checks=(), comment="", pkg=None, store="mysql"):
    ORDER.append(name)
    TABLES[name] = dict(name=name, cols=cols, pk=pk or [c["name"] for c in cols if c.get("pk")],
                        uks=list(uks), idx=list(idx), checks=list(checks),
                        comment=comment, pkg=pkg, fks=[], store=store)


FKS = []


def FK(child, cols, parent, pcols, on_delete="RESTRICT", label="", logical=False):
    fk = dict(child=child, cols=cols, parent=parent, pcols=pcols, on_delete=on_delete, label=label,
              logical=logical)
    FKS.append(fk)
    TABLES[child]["fks"].append(fk)


P1 = "Modules 1 & 2 — Identity, Profile, Lifecycle & Sessions"
P2 = "Modules 3 & 4 — Facilities, Service Modules & Access Model"
P3 = "Modules 3 & 4 — Governance Requests"
P4 = "Module 5 — Audit Trail (MongoDB: wahrden_audit)"

# ------------------------------------------------------------------ tables (FK-safe order)
T("users", [
    C("user_id", ID, pk=True, auto=True),
    G("Profile — Questionnaire Section 3 (required for UC-IAL-01)"),
    C("first_name", "VARCHAR(100)", tag="editable"),
    C("middle_name", "VARCHAR(100)", tag="editable"),
    C("last_name", "VARCHAR(100)", tag="editable"),
    C("suffix", "VARCHAR(20)", tag="editable", comment="Required per Section 3"),
    C("email_address", "VARCHAR(255)", uk=True, tag="editable",
      comment="Duplicate/conflict handling per UC-IAL-01 EF-03"),
    C("contact_number", "VARCHAR(20)", tag="editable",
      comment="PH national/international format validated in application; no client-supplied regex"),
    C("position_job_title", "VARCHAR(150)", tag="editable"),
    C("sex", "ENUM('Male','Female')", tag="governed"),
    C("birthday", "DATE", tag="editable"),
    G("Optional — Section 3"),
    C("preferred_name", "VARCHAR(100)", null=True, tag="editable"),
    C("employee_personnel_id", "VARCHAR(50)", null=True),
    C("professional_role", "VARCHAR(100)", null=True),
    C("employment_status", "VARCHAR(50)", null=True, comment="No authoritative value list supplied"),
    G("Lifecycle & authentication — centrally governed (Section 5)"),
    C("account_status", "ENUM('Active','Inactive','Deactivated')", default="'Active'", tag="governed"),
    C("password_hash", "VARCHAR(255)", null=True, tag="governed",
      comment="Credential storage mechanism not yet confirmed"),
    C("registered_recovery_email", "VARCHAR(255)", null=True, tag="governed"),
    C("device_auth_enabled", "BOOLEAN", default="FALSE", tag="governed"),
    C("last_successful_login_at", "DATETIME", null=True, tag="governed",
      comment="Indexed for 51-consecutive-day Active-to-Inactive rule"),
    C("failed_login_attempts", "INT", default="0", tag="governed",
      comment="Provisional 5-attempt threshold (Section 5/12)"),
    C("temp_restriction_until", "DATETIME", null=True, tag="governed",
      comment="Provisional 15-minute auto-clearing restriction (UC-ASS-03 EF-05)"),
    C("created_at", "DATETIME", default="CURRENT_TIMESTAMP"),
    C("updated_at", "DATETIME", default="CURRENT_TIMESTAMP", onupdate=True),
], idx=[("idx_users_inactivity_eval", ["account_status", "last_successful_login_at"])],
   checks=[("chk_users_failed_attempts", "failed_login_attempts >= 0")],
   comment="Centralized identity and account lifecycle (UC-IAL-01..03, UC-ASS-01..03)", pkg=P1)

T("user_professional_profiles", [
    C("user_id", ID, pk=True),
    C("designation", "VARCHAR(150)", null=True, tag="editable", comment="WAHGYU-UC-03.1; does not change authorization"),
    C("employer", "VARCHAR(200)", null=True, tag="editable", comment="WAHGYU-UC-03.1"),
    C("accreditation_number", "VARCHAR(50)", null=True, tag="editable",
      comment="WAHGYU-UC-03.1 / PhilHealth; does not grant a role or accreditation permission"),
    C("prc_number", "VARCHAR(50)", null=True, tag="editable",
      comment="WAHGYU-UC-03.1; PRC license number; does not grant a role"),
    C("updated_at", "DATETIME", default="CURRENT_TIMESTAMP", onupdate=True),
], comment="Professional profile extension, 1:1 with users (WAHGYU-UC-03.1)", pkg=P1)

T("healthcare_facilities", [
    C("facility_id", ID, pk=True, auto=True),
    C("facility_name", "VARCHAR(200)"),
    C("facility_code", "VARCHAR(50)", uk=True),
    C("facility_type", "VARCHAR(50)"),
    C("lgu_municipality", "VARCHAR(100)"),
    C("province", "VARCHAR(100)"),
    C("region", "VARCHAR(100)"),
    C("contact_info", "VARCHAR(255)", null=True),
    C("facility_status", "VARCHAR(30)"),
    C("onboarded_at", "DATETIME", default="CURRENT_TIMESTAMP"),
    C("updated_at", "DATETIME", default="CURRENT_TIMESTAMP", onupdate=True),
], comment="Healthcare facilities (UC-FMG-01, UC-FMG-02)", pkg=P2)

T("service_modules", [
    C("module_id", ID, pk=True, auto=True),
    C("module_code", "VARCHAR(50)", uk=True),
    C("module_name", "VARCHAR(100)", uk=True),
    C("wah_service_domain", SVC3, null=True,
      comment="Owning WAH service where confirmed by its UCDFD; NULL until confirmed"),
    C("is_active", "BOOLEAN", default="TRUE"),
], comment="Module registry: 13 Section 9 modules + 6 WAHgyu operational modules", pkg=P2)

T("roles", [
    C("role_id", ID, pk=True, auto=True),
    C("role_name", "VARCHAR(100)", uk=True),
    C("role_scope", "ENUM('Central_Admin','Facility_Admin','Service_User')"),
    C("description", "VARCHAR(255)", null=True),
    C("is_active", "BOOLEAN", default="TRUE"),
], comment="Reusable roles (UC-AGA-01); no role matrix seeded (Section 7)", pkg=P2)

T("permissions", [
    C("permission_id", ID, pk=True, auto=True),
    C("permission_code", "VARCHAR(100)", uk=True),
    C("permission_name", "VARCHAR(150)"),
    C("module_id", ID, null=True, comment="NULL = WAHrden governance permission not tied to a service module"),
    C("action_type", "VARCHAR(50)"),
], comment="Permitted functions/actions (UC-AGA-01)", pkg=P2)

T("role_permissions", [
    C("role_permission_id", ID, pk=True, auto=True),
    C("role_id", ID),
    C("permission_id", ID),
], uks=[("uk_role_permission", ["role_id", "permission_id"])],
   comment="Role-to-permission configuration (UC-AGA-01)", pkg=P2)

T("facility_module_availabilities", [
    C("facility_module_id", ID, pk=True, auto=True),
    C("facility_id", ID),
    C("module_id", ID),
    C("availability_status", "ENUM('Enabled','Disabled','Config_Failed')"),
    C("configured_by_admin_id", ID),
    C("configured_at", "DATETIME", default="CURRENT_TIMESTAMP", onupdate=True),
], uks=[("uk_facility_module", ["facility_id", "module_id"])],
   comment="Per-facility module availability (UC-FMG-01, UC-FMG-03); separate from user access", pkg=P2)

T("user_facility_assignments", [
    C("user_facility_id", ID, pk=True, auto=True),
    C("user_id", ID),
    C("facility_id", ID),
    C("assignment_status", "ENUM('Active','Removed')", default="'Active'"),
    C("assigned_by_admin_id", ID),
    C("assigned_at", "DATETIME", default="CURRENT_TIMESTAMP"),
    C("updated_at", "DATETIME", default="CURRENT_TIMESTAMP", onupdate=True),
], uks=[("uk_user_facility", ["user_id", "facility_id"])],
   comment="User-to-facility assignment (Section 3 Facility/Facilities; Section 7 distinct concept)", pkg=P2)

T("governance_requests", [
    C("request_id", ID, pk=True, auto=True),
    C("request_category", CAT),
    C("facility_id", ID),
    C("requested_by_user_id", ID),
    C("request_status", "ENUM('Pending','Approved','Modified_and_Approved','Rejected')", default="'Pending'"),
    C("reviewed_by_admin_id", ID, null=True),
    C("review_decision_reason", "TEXT", null=True,
      comment="Required for Modified_and_Approved and Rejected (Section 6)"),
    C("submitted_at", "DATETIME", default="CURRENT_TIMESTAMP"),
    C("reviewed_at", "DATETIME", null=True),
], uks=[("uk_request_category", ["request_id", "request_category"])],
   idx=[("idx_gr_facility_status", ["facility_id", "request_status"])],
   checks=[
       ("chk_gr_reason_required",
        "request_status NOT IN ('Modified_and_Approved','Rejected') OR "
        "(review_decision_reason IS NOT NULL AND CHAR_LENGTH(TRIM(review_decision_reason)) > 0)"),
       ("chk_gr_review_fields",
        "(request_status = 'Pending' AND reviewed_by_admin_id IS NULL AND reviewed_at IS NULL) OR "
        "(request_status <> 'Pending' AND reviewed_by_admin_id IS NOT NULL AND reviewed_at IS NOT NULL)"),
   ],
   comment="Governance request header (UC-AGA-03..06, UC-FMG-04..05). Decision only; never auto-applied",
   pkg=P3)

T("user_access_assignments", [
    C("assignment_id", ID, pk=True, auto=True),
    C("user_facility_id", ID),
    C("role_id", ID),
    C("assignment_status", "ENUM('Active','Revoked')", default="'Active'"),
    C("assigned_by_admin_id", ID),
    C("source_request_id", ID, null=True, comment="Traceability to an approved request; set by UC-AGA-02, never by approval"),
    C("assigned_at", "DATETIME", default="CURRENT_TIMESTAMP"),
    C("updated_at", "DATETIME", default="CURRENT_TIMESTAMP", onupdate=True),
], uks=[("uk_facility_role", ["user_facility_id", "role_id"])],
   comment="Role held within a facility assignment (UC-AGA-02, evaluated by UC-AGA-07)", pkg=P2)

T("user_assignment_permissions", [
    C("assignment_permission_id", ID, pk=True, auto=True),
    C("assignment_id", ID),
    C("permission_id", ID),
    C("override_type", "ENUM('Grant','Revoke')"),
    C("set_by_admin_id", ID),
    C("set_at", "DATETIME", default="CURRENT_TIMESTAMP"),
], uks=[("uk_assignment_permission", ["assignment_id", "permission_id"])],
   comment="Facility-specific permission overrides per role assignment (Section 7)", pkg=P2)

SUB_CHECK = lambda v: [("chk_%s_category", "request_category = '%s'" % v)]

T("onboarding_request_details", [
    C("request_id", ID, pk=True),
    C("request_category", CAT, default="'FACILITY_USER_ONBOARDING'"),
    C("employee_name", "VARCHAR(250)"),
    C("email_address", "VARCHAR(255)"),
    C("contact_number", "VARCHAR(20)"),
    C("position_job_title", "VARCHAR(150)"),
    C("professional_role", "VARCHAR(100)", comment="Required on this form (Section 6/9)"),
    C("requested_role_id", ID),
    C("reason_for_request", "TEXT"),
    C("requested_effective_date", "DATE"),
    C("supporting_document_url", "VARCHAR(500)", null=True),
    C("modified_approved_details_json", "JSON", null=True, comment="UC-AGA-04 AF-01 Modify and Approve"),
], checks=[("chk_ord_category", "request_category = 'FACILITY_USER_ONBOARDING'")],
   comment="Facility User Onboarding Request (UC-AGA-03/04). Facility = header facility_id. "
           "employment_information excluded until defined", pkg=P3)

T("onboarding_requested_modules", [
    C("request_id", ID, pk=True),
    C("module_id", ID, pk=True),
], comment="Requested Service / Module Access (Section 6)", pkg=P3)

T("onboarding_requested_permissions", [
    C("request_id", ID, pk=True),
    C("permission_id", ID, pk=True),
], comment="Requested Permissions (Section 6)", pkg=P3)

T("access_change_request_details", [
    C("request_id", ID, pk=True),
    C("request_category", CAT, default="'FACILITY_USER_ACCESS_CHANGE'"),
    C("target_user_id", ID),
    C("access_change_type", "ENUM('Add_Access','Remove_Access','Change_Role','Change_Permissions',"
      "'Add_Facility_Assignment','Remove_Facility_Assignment','Change_Service_Module_Access','Other')"),
    C("requested_changes_json", "JSON"),
    C("modified_approved_changes_json", "JSON", null=True),
    C("reason_for_request", "TEXT"),
], checks=[("chk_acrd_category", "request_category = 'FACILITY_USER_ACCESS_CHANGE'")],
   comment="Facility User Access Change Request (UC-AGA-05/06)", pkg=P3)

T("module_change_request_details", [
    C("request_id", ID, pk=True),
    C("request_category", CAT, default="'FACILITY_MODULE_CHANGE'"),
    C("target_module_id", ID),
    C("module_change_type", "ENUM('Add','Remove','Enable','Disable','Modify_Configuration')"),
    C("supporting_reason", "TEXT"),
    C("modified_approved_config_json", "JSON", null=True),
], checks=[("chk_mcrd_category", "request_category = 'FACILITY_MODULE_CHANGE'")],
   comment="Facility Module Change Request (UC-FMG-04/05)", pkg=P3)

T("user_sessions", [
    C("session_id", ID, pk=True, auto=True),
    C("user_id", ID, comment="Display: User"),
    C("facility_id", ID, null=True, comment="Display: Facility (show unavailable if NULL)"),
    C("wah_service_app", "ENUM('WAH4C','WAH4H','WAH4PCE','WAHrden_Portal')", comment="Display: WAH Service/Application"),
    C("login_time", "DATETIME", comment="Display: Login Time"),
    C("last_activity", "DATETIME", comment="Display: Last Activity"),
    C("session_status", "ENUM('Active','Terminated','Expired','Invalidated_By_Deactivation')",
      default="'Active'", comment="Display: Session Status"),
    C("device_info", "VARCHAR(255)", null=True, comment="Display: Device Information"),
    C("browser_info", "VARCHAR(255)", null=True, comment="Display: Browser Information"),
    C("ip_address", "VARCHAR(45)", null=True, comment="Display: IP Address (IPv4/IPv6)"),
    C("terminated_by_admin_id", ID, null=True, comment="WAH Central Administrator only (Section 8)"),
    C("terminated_at", "DATETIME", null=True),
], idx=[("idx_sessions_user_status", ["user_id", "session_status"])],
   checks=[("chk_sessions_termination",
            "(session_status = 'Terminated' AND terminated_by_admin_id IS NOT NULL AND terminated_at IS NOT NULL) OR "
            "(session_status <> 'Terminated' AND terminated_by_admin_id IS NULL)")],
   comment="Active sessions and termination (Section 8, UC-ASS-04)", pkg=P1)

T("application_account_associations", [
    C("association_id", ID, pk=True, auto=True),
    C("user_id", ID),
    C("external_service", SVC3),
    C("external_account_identifier", "VARCHAR(255)"),
    C("linked_at", "DATETIME", default="CURRENT_TIMESTAMP"),
    C("association_status", "VARCHAR(30)"),
], uks=[("uk_external_account", ["external_service", "external_account_identifier"])],
   comment="Existing service account linkage where required (Figure XXXIIIb); mechanism unconfirmed", pkg=P1)

T("audit_logs", [
    C("_id", "ObjectId", pk=True, comment="audit_id"),
    C("actor_type", "ENUM('User','External_Service','System')",
      comment="System = WAHrden internal automation, e.g. 51-day inactivity"),
    C("actor_user_id", "Long", null=True, comment="Logical reference to users.user_id"),
    C("external_service_actor", "ENUM('WAH4C','WAH4H','WAH4PCE')", null=True, comment="UC-IAL-03, UC-AGA-07"),
    C("use_case_code", "String"),
    C("action_type", "String"),
    C("affected_resource_type", "String"),
    C("affected_resource_id", "Long", null=True, comment="Polymorphic; typed by affected_resource_type"),
    C("facility_id", "Long", null=True, comment="Logical reference to healthcare_facilities.facility_id"),
    C("outcome", "ENUM('Success','Denied','Failure')", comment="Denied and failed actions are logged (Sections 7, 8)"),
    C("reason_or_context", "String", null=True),
    C("previous_state_json", "Object", null=True),
    C("resulting_state_json", "Object", null=True),
    C("created_at", "Date"),
], idx=[("idx_audit_created", ["created_at"]),
        ("idx_audit_usecase_outcome", ["use_case_code", "outcome"]),
        ("idx_audit_resource", ["affected_resource_type", "affected_resource_id"]),
        ("idx_audit_actor_user", ["actor_user_id", "created_at"]),
        ("idx_audit_facility", ["facility_id", "created_at"])],
   checks=[("val_audit_actor", "actor_type consistent with actor_user_id / external_service_actor"),
           ("val_audit_usecase", "use_case_code matches ^UC-(IAL|ASS|AGA|FMG|OSO)-0[1-7]$")],
   comment="Append-only audit trail for all 21 use cases (Sections 7, 8)", pkg=P4, store="mongodb")

# ------------------------------------------------------------------ foreign keys
FK("permissions", ["module_id"], "service_modules", ["module_id"], label="scopes")
FK("role_permissions", ["role_id"], "roles", ["role_id"], label="grants")
FK("role_permissions", ["permission_id"], "permissions", ["permission_id"], label="granted via")
FK("facility_module_availabilities", ["facility_id"], "healthcare_facilities", ["facility_id"], label="has availability")
FK("facility_module_availabilities", ["module_id"], "service_modules", ["module_id"], label="made available as")
FK("facility_module_availabilities", ["configured_by_admin_id"], "users", ["user_id"], label="configures")
FK("user_facility_assignments", ["user_id"], "users", ["user_id"], label="assigned to")
FK("user_facility_assignments", ["facility_id"], "healthcare_facilities", ["facility_id"], label="has members")
FK("user_facility_assignments", ["assigned_by_admin_id"], "users", ["user_id"], label="assigns")
FK("governance_requests", ["facility_id"], "healthcare_facilities", ["facility_id"], label="request facility")
FK("governance_requests", ["requested_by_user_id"], "users", ["user_id"], label="submits")
FK("governance_requests", ["reviewed_by_admin_id"], "users", ["user_id"], label="reviews")
FK("user_access_assignments", ["user_facility_id"], "user_facility_assignments", ["user_facility_id"], label="holds role in")
FK("user_access_assignments", ["role_id"], "roles", ["role_id"], label="assigned as")
FK("user_access_assignments", ["assigned_by_admin_id"], "users", ["user_id"], label="assigns")
FK("user_access_assignments", ["source_request_id"], "governance_requests", ["request_id"], label="traced to")
FK("user_assignment_permissions", ["assignment_id"], "user_access_assignments", ["assignment_id"], label="overrides")
FK("user_assignment_permissions", ["permission_id"], "permissions", ["permission_id"], label="overridden in")
FK("user_assignment_permissions", ["set_by_admin_id"], "users", ["user_id"], label="sets")
FK("onboarding_request_details", ["request_id", "request_category"], "governance_requests",
   ["request_id", "request_category"], label="is a (ONBOARDING)")
FK("onboarding_request_details", ["requested_role_id"], "roles", ["role_id"], label="requested role")
FK("onboarding_requested_modules", ["request_id"], "onboarding_request_details", ["request_id"], label="requests modules")
FK("onboarding_requested_modules", ["module_id"], "service_modules", ["module_id"], label="requested in")
FK("onboarding_requested_permissions", ["request_id"], "onboarding_request_details", ["request_id"], label="requests permissions")
FK("onboarding_requested_permissions", ["permission_id"], "permissions", ["permission_id"], label="requested in")
FK("access_change_request_details", ["request_id", "request_category"], "governance_requests",
   ["request_id", "request_category"], label="is a (ACCESS_CHANGE)")
FK("access_change_request_details", ["target_user_id"], "users", ["user_id"], label="targets")
FK("module_change_request_details", ["request_id", "request_category"], "governance_requests",
   ["request_id", "request_category"], label="is a (MODULE_CHANGE)")
FK("module_change_request_details", ["target_module_id"], "service_modules", ["module_id"], label="targets")
FK("user_sessions", ["user_id"], "users", ["user_id"], label="holds")
FK("user_sessions", ["facility_id"], "healthcare_facilities", ["facility_id"], on_delete="SET NULL", label="session context")
FK("user_sessions", ["terminated_by_admin_id"], "users", ["user_id"], label="terminates")
FK("application_account_associations", ["user_id"], "users", ["user_id"], label="linked to")
FK("user_professional_profiles", ["user_id"], "users", ["user_id"], label="has professional profile")
FK("audit_logs", ["actor_user_id"], "users", ["user_id"], label="acts", logical=True)
FK("audit_logs", ["facility_id"], "healthcare_facilities", ["facility_id"], label="facility context", logical=True)

# (code, name, wah_service_domain or None)
MODULES_Q9 = [("PATIENT_ITR", "Patient ITR", "WAH4C"), ("CONSULTATION", "Consultation", "WAH4C"),
              ("ANIMAL_BITE", "Animal Bite", None), ("TUBERCULOSIS", "Tuberculosis Module", None),
              ("DENTAL", "Dental", "WAH4C"), ("MATERNAL_CARE", "Maternal Care", None),
              ("CHILD_CARE", "Child Care", None), ("ADOLESCENT", "Adolescent", None), ("NCD", "NCD", None),
              ("DEATH", "Death Module", None), ("NUTRITION", "Nutrition", None),
              ("MENTAL_HEALTH", "Mental Health", None), ("FAMILY_PLANNING", "Family Planning", None)]
MODULES_WAHGYU = [("LAB_DIAGNOSTICS", "Lab & Diagnostics", "WAH4C"),
                  ("MEDICATION_DISPENSING", "Medication Dispensing", "WAH4C"),
                  ("APPOINTMENTS", "Appointments", "WAH4C"),
                  ("HEALTH_INFO_EXCHANGE", "Health Information Exchange", "WAH4C"),
                  ("PHILHEALTH_SERVICES", "PhilHealth Services", "WAH4C"),
                  ("REPORTS", "Reports", "WAH4C")]

GOV_NOTE = ("Approved / Modified_and_Approved records the governance decision ONLY. It never "
            "automatically creates an account, alters access, or changes module availability. "
            "Those changes are applied separately and manually by a WAH Central Administrator "
            "(UC-IAL-01, UC-AGA-02, UC-FMG-03). No database triggers act on request approval.")

# ------------------------------------------------------------------ helpers
def cols_of(t):
    return [c for c in TABLES[t]["cols"] if c["kind"] == "col"]


def col(t, n):
    return next(c for c in cols_of(t) if c["name"] == n)


def fk_cols(t):
    return {c for fk in TABLES[t]["fks"] for c in fk["cols"]}


def uk_cols(t):
    s = {c["name"] for c in cols_of(t) if c["uk"]}
    return s


# ------------------------------------------------------------------ SQL
def sql_col(c):
    s = f"  `{c['name']}` {c['type']}"
    s += " NULL" if c["null"] else " NOT NULL"
    if c["default"] is not None:
        s += f" DEFAULT {c['default']}"
    if c["onupdate"]:
        s += " ON UPDATE CURRENT_TIMESTAMP"
    if c["auto"]:
        s += " AUTO_INCREMENT"
    cm = []
    if c["tag"] == "editable":
        cm.append("User-editable in UC-IAL-03")
    if c["tag"] == "governed":
        cm.append("Centrally governed; protected from UC-IAL-03")
    if c["comment"]:
        cm.append(c["comment"])
    if cm:
        s += " COMMENT '" + "; ".join(cm).replace("'", "''") + "'"
    return s


def emit_sql():
    L = []
    L += [
        "-- =====================================================================",
        "-- WAHrden_Schema_v10.4.sql",
        "-- WAHrden v10.4 centralized identity, access and governance schema",
        "-- Target: MySQL 8.0.16+ (CHECK constraints enforced), InnoDB, utf8mb4",
        "-- Sources: WAHrden_UCDFD_v10.4; TheseCAYA_SSYADD1 Final Paper (Figures XXXIIIa/b);",
        "--          WAH Batch 2 Architecture; WAHrden Questionnaire Processed Requirements Reference",
        "-- Generated from the same definitions as WAHrden_ERD_Master.puml, the",
        "-- Figure XXXIIIa / XXXIIIb ERD views and WAHrden_Audit_MongoDB_v10.4.js.",
        "--",
        "-- EXCLUDED by baseline: patient/clinical records; other_wah_identifier (Sections 2-3);",
        "-- employment_information subfields (Section 6); 'Retired' account status (Section 5).",
        "--",
        "-- GOVERNANCE RULE (Sections 6 and 9):",
    ] + ["--   " + ln for ln in textwrap.wrap(GOV_NOTE, 80)] + [
        "--   This script intentionally defines NO triggers.",
        "--",
        "-- DELETE RULES: ON DELETE RESTRICT on every identity and governance link so historical",
        "-- identity records are retained (UC-IAL-02). ON DELETE SET NULL is used only for",
        "-- user_sessions.facility_id (transient session context).",
        "-- Accounts are never hard-deleted; lifecycle uses account_status.",
        "--",
        "-- AUDIT TRAIL: stored in MongoDB (database wahrden_audit, collection audit_logs);",
        "-- see WAHrden_Audit_MongoDB_v10.4.js. audit_logs.actor_user_id and facility_id are",
        "-- logical references to this schema (no cross-store foreign keys).",
        "-- =====================================================================",
        "",
        "CREATE DATABASE IF NOT EXISTS `wahrden`",
        "  DEFAULT CHARACTER SET utf8mb4 DEFAULT COLLATE utf8mb4_0900_ai_ci;",
        "USE `wahrden`;",
        "SET NAMES utf8mb4;",
        "",
    ]
    for n in ORDER:
        t = TABLES[n]
        if t["store"] != "mysql":
            continue
        L.append(f"-- {'-' * 69}")
        L.append(f"-- {n}: {t['comment']}")
        if n == "governance_requests":
            L.append("-- NOTE: " + GOV_NOTE)
        L.append(f"-- {'-' * 69}")
        body = [sql_col(c) for c in cols_of(n)]
        body.append("  PRIMARY KEY (" + ", ".join(f"`{x}`" for x in t["pk"]) + ")")
        for c in cols_of(n):
            if c["uk"]:
                body.append(f"  UNIQUE KEY `uk_{n[:40]}_{c['name']}` (`{c['name']}`)")
        for name, cs in t["uks"]:
            body.append(f"  UNIQUE KEY `{name}` (" + ", ".join(f"`{x}`" for x in cs) + ")")
        for name, cs in t["idx"]:
            body.append(f"  KEY `{name}` (" + ", ".join(f"`{x}`" for x in cs) + ")")
        for i, fk in enumerate(t["fks"], 1):
            nm = f"fk_{n[:30]}_{'_'.join(fk['cols'])[:24]}"
            body.append(f"  CONSTRAINT `{nm}` FOREIGN KEY (" + ", ".join(f"`{x}`" for x in fk["cols"]) +
                        f") REFERENCES `{fk['parent']}` (" + ", ".join(f"`{x}`" for x in fk["pcols"]) +
                        f") ON DELETE {fk['on_delete']} ON UPDATE RESTRICT")
        for name, expr in t["checks"]:
            body.append(f"  CONSTRAINT `{name}` CHECK ({expr})")
        L.append(f"CREATE TABLE `{n}` (")
        L.append(",\n".join(body))
        L.append(") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci")
        L.append(f"  COMMENT='{t['comment'][:2048]}';")
        L.append("")
    L.append("-- =====================================================================")
    L.append("-- Seed: registered service modules (19).")
    L.append("-- No roles, permissions or role_permissions are seeded: Section 7 states the")
    L.append("-- questionnaire examples are not an authoritative role-permission matrix.")
    L.append("-- =====================================================================")
    q = lambda d: "NULL" if d is None else f"'{d}'"
    L.append("-- (a) 13 confirmed active modules (Questionnaire Section 9). wah_service_domain is set")
    L.append("--     to WAH4C only where the WAHgyu UCDFD defines the module (ITR, Consultation, Dental);")
    L.append("--     the remainder stay NULL until the owning WAH service is confirmed.")
    L.append("INSERT INTO `service_modules` (`module_code`, `module_name`, `wah_service_domain`, `is_active`) VALUES")
    L.append(",\n".join(f"  ('{c}', '{nm}', {q(d)}, TRUE)" for c, nm, d in MODULES_Q9) + ";")
    L.append("")
    L.append("-- (b) WAHgyu (WAH4C) operational modules defined in the WAH4Clinic UCDFD")
    L.append("--     (WAHGYU-UC-07 to UC-12).")
    L.append("INSERT INTO `service_modules` (`module_code`, `module_name`, `wah_service_domain`, `is_active`) VALUES")
    L.append(",\n".join(f"  ('{c}', '{nm}', {q(d)}, TRUE)" for c, nm, d in MODULES_WAHGYU) + ";")
    L.append("")
    return "\n".join(L)


# ------------------------------------------------------------------ PlantUML
STYLE = """hide circle
hide empty members
skinparam linetype ortho
skinparam defaultFontName Arial
skinparam defaultFontSize 11
skinparam shadowing false
skinparam backgroundColor #FFFFFF
skinparam titleFontSize 16
skinparam titleFontStyle bold
skinparam nodesep 55
skinparam ranksep 65
skinparam class {
  BackgroundColor #FFFFFF
  BorderColor #2F5B8C
  HeaderBackgroundColor #E8EFF7
  ArrowColor #333333
  FontStyle bold
  AttributeFontSize 10
}
skinparam class<<MongoDB collection>> {
  BackgroundColor #F3FAF4
  BorderColor #3A7D44
  HeaderBackgroundColor #DCEFE0
}
skinparam class<<reference>> {
  BackgroundColor #F4F4F4
  BorderColor #9A9A9A
  HeaderBackgroundColor #E2E2E2
}
skinparam package {
  BorderColor #8A8A8A
  FontSize 12
  FontStyle bold
}
skinparam note {
  BackgroundColor #FFF9DB
  BorderColor #D6B656
  FontSize 10
}
skinparam legend {
  BackgroundColor #FFFFFF
  BorderColor #8A8A8A
  FontSize 10
}"""

LEGEND = """legend top left
<b>Key</b>
* = mandatory (NOT NULL)      PK = primary key      FK = foreign key      UK = unique
<<editable>> = user-editable in UC-IAL-03 via WAH4C, WAH4H or WAH4PCE
<<governed>> = centrally governed; protected from UC-IAL-03
<<reference>> (grey) = shown for FK context only; full definition in WAHrden_ERD_Master
<<MongoDB collection>> (green) = stored in MongoDB; dashed lines = logical references (no FK)
Definitions are identical to WAHrden_Schema_v10.4.sql and WAHrden_Audit_MongoDB_v10.4.js
Excluded: patient/clinical data, other_wah_identifier, employment_information subfields, "Retired" status
endlegend"""


def puml_type(c):
    return c["type"].replace(" UNSIGNED", "")


def puml_col(t, c):
    s = "  " + ("* " if not c["null"] else "") + f"{c['name']} : {puml_type(c)}"
    tags = []
    if c["name"] in TABLES[t]["pk"]:
        tags.append("<<PK>>")
    if c["name"] in fk_cols(t):
        tags.append("<<ref>>" if TABLES[t]["store"] == "mongodb" else "<<FK>>")
    if c["uk"]:
        tags.append("<<UK>>")
    if c["tag"]:
        tags.append(f"<<{c['tag']}>>")
    if tags:
        s += " " + " ".join(tags)
    return s


def puml_entity(t, ref_cols=None):
    tb = TABLES[t]
    L = []
    if ref_cols is not None:
        L.append(f'entity "{t}" as {t} <<reference>> {{')
        for n in ref_cols:
            L.append(puml_col(t, col(t, n)))
        L.append("}")
        return "\n".join(L)
    stereo = " <<MongoDB collection>>" if tb["store"] == "mongodb" else ""
    L.append(f'entity "{t}" as {t}{stereo} {{')
    pkc = [c for c in cols_of(t) if c["name"] in tb["pk"]]
    for c in pkc:
        L.append(puml_col(t, c))
    L.append("  --")
    for item in tb["cols"]:
        if item["kind"] == "group":
            if L[-1] != "  --":
                L.append("  --")
            L.append(f"  <i>{item['label']}</i>")
        elif item["name"] not in tb["pk"]:
            L.append(puml_col(t, item))
    extra = [f"UK ({', '.join(cs)})" for _, cs in tb["uks"]]
    extra += [(f"VALIDATOR {nm}" if tb["store"] == "mongodb" else f"CHECK {nm}") for nm, _ in tb["checks"]]
    if extra:
        L.append("  ..")
        L += ["  " + e for e in extra]
    L.append("}")
    return "\n".join(L)


def rel(fk):
    child, parent = fk["child"], fk["parent"]
    nullable = any(col(child, c)["null"] for c in fk["cols"])
    pside = "|o" if nullable else "||"
    pk = TABLES[child]["pk"]
    unique = (fk["cols"] == pk) or (len(fk["cols"]) == 1 and col(child, fk["cols"][0])["uk"]) \
        or (fk["cols"][0] in pk and len(pk) == 1)
    cside = "o|" if unique else "o{"
    lbl = fk["label"]
    if fk["cols"][0] not in ("request_id",) and fk["cols"][0] != fk["pcols"][0]:
        lbl += f" ({fk['cols'][0]})"
    if fk["logical"]:
        return f'{parent} {pside}..{cside} {child} : "{lbl} [logical ref]"'
    if fk["on_delete"] != "RESTRICT":
        lbl += f" [ON DELETE {fk['on_delete']}]"
    return f'{parent} {pside}--{cside} {child} : "{lbl}"'


NOTES = {
    "gov": ("governance_requests", "<b>Governance decision only (Sections 6, 9)</b>\n" +
            "Approved / Modified_and_Approved records the governance\n"
            "decision ONLY. It never automatically creates an account,\n"
            "alters access, or changes module availability. A WAH Central\n"
            "Administrator applies changes separately (UC-IAL-01, UC-AGA-02,\n"
            "UC-FMG-03). No database triggers act on request approval.\n"
            "Subtype rows are pinned to their category by the composite\n"
            "FK (request_id, request_category)."),
    "access": ("user_access_assignments", "<b>Access model (Section 7): User -> Facility -> Role -> Module -> Permission</b>\n"
               "user_facility_assignments: user-to-facility (many facilities per user).\n"
               "user_access_assignments: roles held within a facility (many roles).\n"
               "Effective permissions = role_permissions + Grant - Revoke overrides\n"
               "(user_assignment_permissions), so a module's permissions can differ\n"
               "by facility. Facility module availability is a separate table;\n"
               "UC-AGA-07 evaluates both."),
    "life": ("users", "<b>Lifecycle & authentication (Section 5)</b>\n"
             "Active -> Inactive after 51 consecutive days without a successful\n"
             "login (COALESCE(last_successful_login_at, created_at)); sessions,\n"
             "roles and access are kept. Deactivated invalidates active sessions\n"
             "(Invalidated_By_Deactivation). Provisional: 5 failed attempts ->\n"
             "temp_restriction_until = now + 15 min, auto-clearing (UC-ASS-03 EF-05)."),
    "audit": ("audit_logs", "<b>Audit trail (Sections 7, 8) — MongoDB</b>\n"
              "Collection wahrden_audit.audit_logs. Success, Denied and Failure\n"
              "are all logged, including session termination. actor_type System =\n"
              "WAHrden internal automation (e.g. 51-day inactivity). External\n"
              "services are actors in UC-IAL-03 and UC-AGA-07. Append-only: the\n"
              "API role has insert and find only. actor_user_id and facility_id\n"
              "are logical references checked by the API (no cross-store FKs)."),
}


def emit_puml(fname, title, full, refs, notes, packaged):
    present = set(full) | set(refs)
    L = [f"@startuml {fname}",
         "' " + "=" * 69,
         f"' {fname}.puml — WAHrden v10.4",
         "' Generated from the same definitions as WAHrden_Schema_v10.4.sql",
         "' and WAHrden_Audit_MongoDB_v10.4.js",
         "' " + "=" * 69,
         STYLE, "", f"title {title}", "", LEGEND, ""]
    if packaged:
        for p in (P1, P2, P3, P4):
            members = [t for t in ORDER if t in full and TABLES[t]["pkg"] == p]
            if not members:
                continue
            L.append(f'package "{p}" {{')
            for t in members:
                L.append(puml_entity(t))
                L.append("")
            L.append("}")
            L.append("")
    else:
        for t in ORDER:
            if t in full:
                L.append(puml_entity(t))
                L.append("")
    for t in ORDER:
        if t in refs:
            L.append(puml_entity(t, refs[t]))
            L.append("")
    L.append("' --- Relationships (crow's foot; derived from the DDL foreign keys)")
    for fk in FKS:
        child_ok = fk["child"] in full or (fk["child"] in refs and all(c in refs[fk["child"]] for c in fk["cols"]))
        if child_ok and fk["parent"] in present and (fk["child"] in full or fk["parent"] in full):
            L.append(rel(fk))
    L.append("")
    for k in notes:
        anchor, text = NOTES[k]
        if anchor in present:
            L.append(f"note as N_{k}\n{text}\nend note\nN_{k} .. {anchor}\n")
    L.append("@enduml\n")
    with open(os.path.join(OUT, fname + ".puml"), "w") as f:
        f.write("\n".join(L))


ALL = list(ORDER)
emit_puml("WAHrden_ERD_Master", "WAHrden v10.4 — Unified Entity-Relationship Diagram (Master, Crow's Foot)",
          ALL, {}, ["gov", "access", "life", "audit"], packaged=True)

A_FULL = ["healthcare_facilities", "service_modules", "facility_module_availabilities", "roles", "permissions",
          "role_permissions", "user_facility_assignments", "user_access_assignments", "user_assignment_permissions"]
emit_puml("Figure_XXXIIIa_ERD_Access_and_Module_Governance",
          "Figure XXXIIIa. Entity-Relationship View: Access and Module Governance",
          A_FULL, {"users": ["user_id", "account_status"],
                   "governance_requests": ["request_id", "request_category", "request_status"]},
          ["access"], packaged=False)

B_FULL = ["users", "user_professional_profiles", "user_sessions", "application_account_associations", "governance_requests",
          "onboarding_request_details", "onboarding_requested_modules", "onboarding_requested_permissions",
          "access_change_request_details", "module_change_request_details", "audit_logs"]
emit_puml("Figure_XXXIIIb_ERD_Lifecycle_and_Requests",
          "Figure XXXIIIb. Entity-Relationship View: Lifecycle and Requests",
          B_FULL, {"healthcare_facilities": ["facility_id", "facility_name", "facility_code"],
                   "roles": ["role_id", "role_name"],
                   "service_modules": ["module_id", "module_code", "module_name"],
                   "permissions": ["permission_id", "permission_code"]},
          ["gov", "life", "audit"], packaged=False)

with open(os.path.join(OUT, "WAHrden_Schema_v10.4.sql"), "w") as f:
    f.write(emit_sql())

# ------------------------------------------------------------------ MongoDB (audit store)
import json, re as _re


def bson_of(c):
    t = c["type"]
    m = _re.match(r"ENUM\((.*)\)", t)
    if m:
        vals = [v.strip().strip("'") for v in m.group(1).split(",")]
        types = ["string"]
        spec = {"enum": vals + ([None] if c["null"] else [])}
    else:
        types = {"ObjectId": ["objectId"], "Long": ["int", "long"], "String": ["string"],
                 "Date": ["date"], "Object": ["object"]}[t]
        spec = {}
        if c["name"] == "use_case_code":
            spec["pattern"] = "^UC-(IAL|ASS|AGA|FMG|OSO)-0[1-7]$"
        if t == "String" and c["name"] != "use_case_code":
            spec["minLength"] = 1
    bt = types + (["null"] if c["null"] else [])
    out = {"bsonType": bt[0] if len(bt) == 1 else bt}
    out.update(spec)
    if c["comment"]:
        out["description"] = c["comment"]
    return out


def mongo_validator(t):
    cols = cols_of(t)
    schema = {"bsonType": "object",
              "required": [c["name"] for c in cols if not c["null"] and c["name"] != "_id"],
              "additionalProperties": False,
              "properties": {c["name"]: bson_of(c) for c in cols}}
    actor_rule = {"$or": [
        {"actor_type": "User", "actor_user_id": {"$ne": None}, "external_service_actor": None},
        {"actor_type": "External_Service", "external_service_actor": {"$ne": None}},
        {"actor_type": "System", "actor_user_id": None, "external_service_actor": None},
    ]}
    return {"$and": [{"$jsonSchema": schema}, actor_rule]}


def emit_mongo():
    t = "audit_logs"
    v = json.dumps(mongo_validator(t), indent=2)
    L = [
        "// =====================================================================",
        "// WAHrden_Audit_MongoDB_v10.4.js",
        "// WAHrden v10.4 Central Audit & Activity Log Store (MongoDB 6.0+)",
        "// Run: mongosh \"<connection-uri>\" WAHrden_Audit_MongoDB_v10.4.js",
        "// Generated from the same definitions as WAHrden_Schema_v10.4.sql and the ERDs.",
        "//",
        "// Append-only audit trail for all 21 use cases (Questionnaire Sections 7 and 8):",
        "// successful, denied and failed actions are all recorded. The API connects with",
        "// the wahrdenAuditWriter role (insert + find only); no role grants update or",
        "// remove on this collection. actor_user_id and facility_id are logical",
        "// references to the MySQL schema, checked by the API (no cross-store FKs).",
        "// IDs from MySQL must be written as Int32/Long (not Double).",
        "// No TTL index: a retention period has not been specified.",
        "// =====================================================================",
        "",
        'const auditDb = db.getSiblingDB("wahrden_audit");',
        "",
        f"auditDb.createCollection(\"{t}\", {{",
        "  validationLevel: \"strict\",",
        "  validationAction: \"error\",",
        "  validator: " + v.replace("\n", "\n  "),
        "});",
        "",
    ]
    for name, cs in TABLES[t]["idx"]:
        keys = ", ".join(f"{c}: {-1 if c == 'created_at' else 1}" for c in cs)
        L.append(f"auditDb.{t}.createIndex({{ {keys} }}, {{ name: \"{name}\" }});")
    L += [
        "",
        "// Append-only roles: no update, remove or drop privileges.",
        "auditDb.createRole({",
        "  role: \"wahrdenAuditWriter\",",
        f"  privileges: [{{ resource: {{ db: \"wahrden_audit\", collection: \"{t}\" }}, actions: [\"insert\", \"find\"] }}],",
        "  roles: []",
        "});",
        "auditDb.createRole({",
        "  role: \"wahrdenAuditReader\",",
        f"  privileges: [{{ resource: {{ db: \"wahrden_audit\", collection: \"{t}\" }}, actions: [\"find\"] }}],",
        "  roles: []",
        "});",
        "",
    ]
    return "\n".join(L)


with open(os.path.join(OUT, "WAHrden_Audit_MongoDB_v10.4.js"), "w") as f:
    f.write(emit_mongo())
with open(os.path.join(OUT, "audit_validator.json"), "w") as f:
    json.dump(mongo_validator("audit_logs"), f, indent=2)

print("tables", len(ORDER), "fks", len(FKS))
