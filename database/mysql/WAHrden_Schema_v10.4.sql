-- =====================================================================
-- WAHrden_Schema_v10.4.sql
-- WAHrden v10.4 centralized identity, access and governance schema
-- Target: MySQL 8.0.16+ (CHECK constraints enforced), InnoDB, utf8mb4
-- Sources: WAHrden_UCDFD_v10.4; TheseCAYA_SSYADD1 Final Paper (Figures XXXIIIa/b);
--          WAH Batch 2 Architecture; WAHrden Questionnaire Processed Requirements Reference
-- Generated from the same definitions as WAHrden_ERD_Master.puml, the
-- Figure XXXIIIa / XXXIIIb ERD views and WAHrden_Audit_MongoDB_v10.4.js.
--
-- EXCLUDED by baseline: patient/clinical records; other_wah_identifier (Sections 2-3);
-- employment_information subfields (Section 6); 'Retired' account status (Section 5).
--
-- GOVERNANCE RULE (Sections 6 and 9):
--   Approved / Modified_and_Approved records the governance decision ONLY. It never
--   automatically creates an account, alters access, or changes module availability.
--   Those changes are applied separately and manually by a WAH Central Administrator
--   (UC-IAL-01, UC-AGA-02, UC-FMG-03). No database triggers act on request approval.
--   This script intentionally defines NO triggers.
--
-- DELETE RULES: ON DELETE RESTRICT on every identity and governance link so historical
-- identity records are retained (UC-IAL-02). ON DELETE SET NULL is used only for
-- user_sessions.facility_id (transient session context).
-- Accounts are never hard-deleted; lifecycle uses account_status.
--
-- AUDIT TRAIL: stored in MongoDB (database wahrden_audit, collection audit_logs);
-- see WAHrden_Audit_MongoDB_v10.4.js. audit_logs.actor_user_id and facility_id are
-- logical references to this schema (no cross-store foreign keys).
-- =====================================================================

CREATE DATABASE IF NOT EXISTS `wahrden`
  DEFAULT CHARACTER SET utf8mb4 DEFAULT COLLATE utf8mb4_0900_ai_ci;
USE `wahrden`;
SET NAMES utf8mb4;

-- ---------------------------------------------------------------------
-- users: Centralized identity and account lifecycle (UC-IAL-01..03, UC-ASS-01..03)
-- ---------------------------------------------------------------------
CREATE TABLE `users` (
  `user_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `first_name` VARCHAR(100) NOT NULL COMMENT 'User-editable in UC-IAL-03',
  `middle_name` VARCHAR(100) NOT NULL COMMENT 'User-editable in UC-IAL-03',
  `last_name` VARCHAR(100) NOT NULL COMMENT 'User-editable in UC-IAL-03',
  `suffix` VARCHAR(20) NOT NULL COMMENT 'User-editable in UC-IAL-03; Required per Section 3',
  `email_address` VARCHAR(255) NOT NULL COMMENT 'User-editable in UC-IAL-03; Duplicate/conflict handling per UC-IAL-01 EF-03',
  `contact_number` VARCHAR(20) NOT NULL COMMENT 'User-editable in UC-IAL-03; PH national/international format validated in application; no client-supplied regex',
  `position_job_title` VARCHAR(150) NOT NULL COMMENT 'User-editable in UC-IAL-03',
  `sex` ENUM('Male','Female') NOT NULL COMMENT 'Centrally governed; protected from UC-IAL-03',
  `birthday` DATE NOT NULL COMMENT 'User-editable in UC-IAL-03',
  `preferred_name` VARCHAR(100) NULL COMMENT 'User-editable in UC-IAL-03',
  `employee_personnel_id` VARCHAR(50) NULL,
  `professional_role` VARCHAR(100) NULL,
  `employment_status` VARCHAR(50) NULL COMMENT 'No authoritative value list supplied',
  `account_status` ENUM('Active','Inactive','Deactivated') NOT NULL DEFAULT 'Active' COMMENT 'Centrally governed; protected from UC-IAL-03',
  `password_hash` VARCHAR(255) NULL COMMENT 'Centrally governed; protected from UC-IAL-03; Credential storage mechanism not yet confirmed',
  `registered_recovery_email` VARCHAR(255) NULL COMMENT 'Centrally governed; protected from UC-IAL-03',
  `device_auth_enabled` BOOLEAN NOT NULL DEFAULT FALSE COMMENT 'Centrally governed; protected from UC-IAL-03',
  `last_successful_login_at` DATETIME NULL COMMENT 'Centrally governed; protected from UC-IAL-03; Indexed for 51-consecutive-day Active-to-Inactive rule',
  `failed_login_attempts` INT NOT NULL DEFAULT 0 COMMENT 'Centrally governed; protected from UC-IAL-03; Provisional 5-attempt threshold (Section 5/12)',
  `temp_restriction_until` DATETIME NULL COMMENT 'Centrally governed; protected from UC-IAL-03; Provisional 15-minute auto-clearing restriction (UC-ASS-03 EF-05)',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`user_id`),
  UNIQUE KEY `uk_users_email_address` (`email_address`),
  KEY `idx_users_inactivity_eval` (`account_status`, `last_successful_login_at`),
  CONSTRAINT `chk_users_failed_attempts` CHECK (failed_login_attempts >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Centralized identity and account lifecycle (UC-IAL-01..03, UC-ASS-01..03)';

-- ---------------------------------------------------------------------
-- user_professional_profiles: Professional profile extension, 1:1 with users (WAHGYU-UC-03.1)
-- ---------------------------------------------------------------------
CREATE TABLE `user_professional_profiles` (
  `user_id` BIGINT UNSIGNED NOT NULL,
  `designation` VARCHAR(150) NULL COMMENT 'User-editable in UC-IAL-03; WAHGYU-UC-03.1; does not change authorization',
  `employer` VARCHAR(200) NULL COMMENT 'User-editable in UC-IAL-03; WAHGYU-UC-03.1',
  `accreditation_number` VARCHAR(50) NULL COMMENT 'User-editable in UC-IAL-03; WAHGYU-UC-03.1 / PhilHealth; does not grant a role or accreditation permission',
  `prc_number` VARCHAR(50) NULL COMMENT 'User-editable in UC-IAL-03; WAHGYU-UC-03.1; PRC license number; does not grant a role',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`user_id`),
  CONSTRAINT `fk_user_professional_profiles_user_id` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Professional profile extension, 1:1 with users (WAHGYU-UC-03.1)';

-- ---------------------------------------------------------------------
-- healthcare_facilities: Healthcare facilities (UC-FMG-01, UC-FMG-02)
-- ---------------------------------------------------------------------
CREATE TABLE `healthcare_facilities` (
  `facility_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `facility_name` VARCHAR(200) NOT NULL,
  `facility_code` VARCHAR(50) NOT NULL,
  `facility_type` VARCHAR(50) NOT NULL,
  `lgu_municipality` VARCHAR(100) NOT NULL,
  `province` VARCHAR(100) NOT NULL,
  `region` VARCHAR(100) NOT NULL,
  `contact_info` VARCHAR(255) NULL,
  `facility_status` VARCHAR(30) NOT NULL,
  `onboarded_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`facility_id`),
  UNIQUE KEY `uk_healthcare_facilities_facility_code` (`facility_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Healthcare facilities (UC-FMG-01, UC-FMG-02)';

-- ---------------------------------------------------------------------
-- service_modules: Module registry: 13 Section 9 modules + 6 WAHgyu operational modules
-- ---------------------------------------------------------------------
CREATE TABLE `service_modules` (
  `module_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `module_code` VARCHAR(50) NOT NULL,
  `module_name` VARCHAR(100) NOT NULL,
  `wah_service_domain` ENUM('WAH4C','WAH4H','WAH4PCE') NULL COMMENT 'Owning WAH service where confirmed by its UCDFD; NULL until confirmed',
  `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (`module_id`),
  UNIQUE KEY `uk_service_modules_module_code` (`module_code`),
  UNIQUE KEY `uk_service_modules_module_name` (`module_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Module registry: 13 Section 9 modules + 6 WAHgyu operational modules';

-- ---------------------------------------------------------------------
-- roles: Reusable roles (UC-AGA-01); no role matrix seeded (Section 7)
-- ---------------------------------------------------------------------
CREATE TABLE `roles` (
  `role_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `role_name` VARCHAR(100) NOT NULL,
  `role_scope` ENUM('Central_Admin','Facility_Admin','Service_User') NOT NULL,
  `description` VARCHAR(255) NULL,
  `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (`role_id`),
  UNIQUE KEY `uk_roles_role_name` (`role_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Reusable roles (UC-AGA-01); no role matrix seeded (Section 7)';

-- ---------------------------------------------------------------------
-- permissions: Permitted functions/actions (UC-AGA-01)
-- ---------------------------------------------------------------------
CREATE TABLE `permissions` (
  `permission_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `permission_code` VARCHAR(100) NOT NULL,
  `permission_name` VARCHAR(150) NOT NULL,
  `module_id` BIGINT UNSIGNED NULL COMMENT 'NULL = WAHrden governance permission not tied to a service module',
  `action_type` VARCHAR(50) NOT NULL,
  PRIMARY KEY (`permission_id`),
  UNIQUE KEY `uk_permissions_permission_code` (`permission_code`),
  CONSTRAINT `fk_permissions_module_id` FOREIGN KEY (`module_id`) REFERENCES `service_modules` (`module_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Permitted functions/actions (UC-AGA-01)';

-- ---------------------------------------------------------------------
-- role_permissions: Role-to-permission configuration (UC-AGA-01)
-- ---------------------------------------------------------------------
CREATE TABLE `role_permissions` (
  `role_permission_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `role_id` BIGINT UNSIGNED NOT NULL,
  `permission_id` BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (`role_permission_id`),
  UNIQUE KEY `uk_role_permission` (`role_id`, `permission_id`),
  CONSTRAINT `fk_role_permissions_role_id` FOREIGN KEY (`role_id`) REFERENCES `roles` (`role_id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `fk_role_permissions_permission_id` FOREIGN KEY (`permission_id`) REFERENCES `permissions` (`permission_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Role-to-permission configuration (UC-AGA-01)';

-- ---------------------------------------------------------------------
-- facility_module_availabilities: Per-facility module availability (UC-FMG-01, UC-FMG-03); separate from user access
-- ---------------------------------------------------------------------
CREATE TABLE `facility_module_availabilities` (
  `facility_module_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `facility_id` BIGINT UNSIGNED NOT NULL,
  `module_id` BIGINT UNSIGNED NOT NULL,
  `availability_status` ENUM('Enabled','Disabled','Config_Failed') NOT NULL,
  `configured_by_admin_id` BIGINT UNSIGNED NOT NULL,
  `configured_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`facility_module_id`),
  UNIQUE KEY `uk_facility_module` (`facility_id`, `module_id`),
  CONSTRAINT `fk_facility_module_availabilities_facility_id` FOREIGN KEY (`facility_id`) REFERENCES `healthcare_facilities` (`facility_id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `fk_facility_module_availabilities_module_id` FOREIGN KEY (`module_id`) REFERENCES `service_modules` (`module_id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `fk_facility_module_availabilities_configured_by_admin_id` FOREIGN KEY (`configured_by_admin_id`) REFERENCES `users` (`user_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Per-facility module availability (UC-FMG-01, UC-FMG-03); separate from user access';

-- ---------------------------------------------------------------------
-- user_facility_assignments: User-to-facility assignment (Section 3 Facility/Facilities; Section 7 distinct concept)
-- ---------------------------------------------------------------------
CREATE TABLE `user_facility_assignments` (
  `user_facility_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `facility_id` BIGINT UNSIGNED NOT NULL,
  `assignment_status` ENUM('Active','Removed') NOT NULL DEFAULT 'Active',
  `assigned_by_admin_id` BIGINT UNSIGNED NOT NULL,
  `assigned_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`user_facility_id`),
  UNIQUE KEY `uk_user_facility` (`user_id`, `facility_id`),
  CONSTRAINT `fk_user_facility_assignments_user_id` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `fk_user_facility_assignments_facility_id` FOREIGN KEY (`facility_id`) REFERENCES `healthcare_facilities` (`facility_id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `fk_user_facility_assignments_assigned_by_admin_id` FOREIGN KEY (`assigned_by_admin_id`) REFERENCES `users` (`user_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='User-to-facility assignment (Section 3 Facility/Facilities; Section 7 distinct concept)';

-- ---------------------------------------------------------------------
-- governance_requests: Governance request header (UC-AGA-03..06, UC-FMG-04..05). Decision only; never auto-applied
-- NOTE: Approved / Modified_and_Approved records the governance decision ONLY. It never automatically creates an account, alters access, or changes module availability. Those changes are applied separately and manually by a WAH Central Administrator (UC-IAL-01, UC-AGA-02, UC-FMG-03). No database triggers act on request approval.
-- ---------------------------------------------------------------------
CREATE TABLE `governance_requests` (
  `request_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `request_category` ENUM('FACILITY_USER_ONBOARDING','FACILITY_USER_ACCESS_CHANGE','FACILITY_MODULE_CHANGE') NOT NULL,
  `facility_id` BIGINT UNSIGNED NOT NULL,
  `requested_by_user_id` BIGINT UNSIGNED NOT NULL,
  `request_status` ENUM('Pending','Approved','Modified_and_Approved','Rejected') NOT NULL DEFAULT 'Pending',
  `reviewed_by_admin_id` BIGINT UNSIGNED NULL,
  `review_decision_reason` TEXT NULL COMMENT 'Required for Modified_and_Approved and Rejected (Section 6)',
  `submitted_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `reviewed_at` DATETIME NULL,
  PRIMARY KEY (`request_id`),
  UNIQUE KEY `uk_request_category` (`request_id`, `request_category`),
  KEY `idx_gr_facility_status` (`facility_id`, `request_status`),
  CONSTRAINT `fk_governance_requests_facility_id` FOREIGN KEY (`facility_id`) REFERENCES `healthcare_facilities` (`facility_id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `fk_governance_requests_requested_by_user_id` FOREIGN KEY (`requested_by_user_id`) REFERENCES `users` (`user_id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `fk_governance_requests_reviewed_by_admin_id` FOREIGN KEY (`reviewed_by_admin_id`) REFERENCES `users` (`user_id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `chk_gr_reason_required` CHECK (request_status NOT IN ('Modified_and_Approved','Rejected') OR (review_decision_reason IS NOT NULL AND CHAR_LENGTH(TRIM(review_decision_reason)) > 0)),
  CONSTRAINT `chk_gr_review_fields` CHECK ((request_status = 'Pending' AND reviewed_by_admin_id IS NULL AND reviewed_at IS NULL) OR (request_status <> 'Pending' AND reviewed_by_admin_id IS NOT NULL AND reviewed_at IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Governance request header (UC-AGA-03..06, UC-FMG-04..05). Decision only; never auto-applied';

-- ---------------------------------------------------------------------
-- user_access_assignments: Role held within a facility assignment (UC-AGA-02, evaluated by UC-AGA-07)
-- ---------------------------------------------------------------------
CREATE TABLE `user_access_assignments` (
  `assignment_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_facility_id` BIGINT UNSIGNED NOT NULL,
  `role_id` BIGINT UNSIGNED NOT NULL,
  `assignment_status` ENUM('Active','Revoked') NOT NULL DEFAULT 'Active',
  `assigned_by_admin_id` BIGINT UNSIGNED NOT NULL,
  `source_request_id` BIGINT UNSIGNED NULL COMMENT 'Traceability to an approved request; set by UC-AGA-02, never by approval',
  `assigned_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`assignment_id`),
  UNIQUE KEY `uk_facility_role` (`user_facility_id`, `role_id`),
  CONSTRAINT `fk_user_access_assignments_user_facility_id` FOREIGN KEY (`user_facility_id`) REFERENCES `user_facility_assignments` (`user_facility_id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `fk_user_access_assignments_role_id` FOREIGN KEY (`role_id`) REFERENCES `roles` (`role_id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `fk_user_access_assignments_assigned_by_admin_id` FOREIGN KEY (`assigned_by_admin_id`) REFERENCES `users` (`user_id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `fk_user_access_assignments_source_request_id` FOREIGN KEY (`source_request_id`) REFERENCES `governance_requests` (`request_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Role held within a facility assignment (UC-AGA-02, evaluated by UC-AGA-07)';

-- ---------------------------------------------------------------------
-- user_assignment_permissions: Facility-specific permission overrides per role assignment (Section 7)
-- ---------------------------------------------------------------------
CREATE TABLE `user_assignment_permissions` (
  `assignment_permission_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `assignment_id` BIGINT UNSIGNED NOT NULL,
  `permission_id` BIGINT UNSIGNED NOT NULL,
  `override_type` ENUM('Grant','Revoke') NOT NULL,
  `set_by_admin_id` BIGINT UNSIGNED NOT NULL,
  `set_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`assignment_permission_id`),
  UNIQUE KEY `uk_assignment_permission` (`assignment_id`, `permission_id`),
  CONSTRAINT `fk_user_assignment_permissions_assignment_id` FOREIGN KEY (`assignment_id`) REFERENCES `user_access_assignments` (`assignment_id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `fk_user_assignment_permissions_permission_id` FOREIGN KEY (`permission_id`) REFERENCES `permissions` (`permission_id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `fk_user_assignment_permissions_set_by_admin_id` FOREIGN KEY (`set_by_admin_id`) REFERENCES `users` (`user_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Facility-specific permission overrides per role assignment (Section 7)';

-- ---------------------------------------------------------------------
-- onboarding_request_details: Facility User Onboarding Request (UC-AGA-03/04). Facility = header facility_id. employment_information excluded until defined
-- ---------------------------------------------------------------------
CREATE TABLE `onboarding_request_details` (
  `request_id` BIGINT UNSIGNED NOT NULL,
  `request_category` ENUM('FACILITY_USER_ONBOARDING','FACILITY_USER_ACCESS_CHANGE','FACILITY_MODULE_CHANGE') NOT NULL DEFAULT 'FACILITY_USER_ONBOARDING',
  `employee_name` VARCHAR(250) NOT NULL,
  `email_address` VARCHAR(255) NOT NULL,
  `contact_number` VARCHAR(20) NOT NULL,
  `position_job_title` VARCHAR(150) NOT NULL,
  `professional_role` VARCHAR(100) NOT NULL COMMENT 'Required on this form (Section 6/9)',
  `requested_role_id` BIGINT UNSIGNED NOT NULL,
  `reason_for_request` TEXT NOT NULL,
  `requested_effective_date` DATE NOT NULL,
  `supporting_document_url` VARCHAR(500) NULL,
  `modified_approved_details_json` JSON NULL COMMENT 'UC-AGA-04 AF-01 Modify and Approve',
  PRIMARY KEY (`request_id`),
  CONSTRAINT `fk_onboarding_request_details_request_id_request_categ` FOREIGN KEY (`request_id`, `request_category`) REFERENCES `governance_requests` (`request_id`, `request_category`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `fk_onboarding_request_details_requested_role_id` FOREIGN KEY (`requested_role_id`) REFERENCES `roles` (`role_id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `chk_ord_category` CHECK (request_category = 'FACILITY_USER_ONBOARDING')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Facility User Onboarding Request (UC-AGA-03/04). Facility = header facility_id. employment_information excluded until defined';

-- ---------------------------------------------------------------------
-- onboarding_requested_modules: Requested Service / Module Access (Section 6)
-- ---------------------------------------------------------------------
CREATE TABLE `onboarding_requested_modules` (
  `request_id` BIGINT UNSIGNED NOT NULL,
  `module_id` BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (`request_id`, `module_id`),
  CONSTRAINT `fk_onboarding_requested_modules_request_id` FOREIGN KEY (`request_id`) REFERENCES `onboarding_request_details` (`request_id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `fk_onboarding_requested_modules_module_id` FOREIGN KEY (`module_id`) REFERENCES `service_modules` (`module_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Requested Service / Module Access (Section 6)';

-- ---------------------------------------------------------------------
-- onboarding_requested_permissions: Requested Permissions (Section 6)
-- ---------------------------------------------------------------------
CREATE TABLE `onboarding_requested_permissions` (
  `request_id` BIGINT UNSIGNED NOT NULL,
  `permission_id` BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (`request_id`, `permission_id`),
  CONSTRAINT `fk_onboarding_requested_permissio_request_id` FOREIGN KEY (`request_id`) REFERENCES `onboarding_request_details` (`request_id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `fk_onboarding_requested_permissio_permission_id` FOREIGN KEY (`permission_id`) REFERENCES `permissions` (`permission_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Requested Permissions (Section 6)';

-- ---------------------------------------------------------------------
-- access_change_request_details: Facility User Access Change Request (UC-AGA-05/06)
-- ---------------------------------------------------------------------
CREATE TABLE `access_change_request_details` (
  `request_id` BIGINT UNSIGNED NOT NULL,
  `request_category` ENUM('FACILITY_USER_ONBOARDING','FACILITY_USER_ACCESS_CHANGE','FACILITY_MODULE_CHANGE') NOT NULL DEFAULT 'FACILITY_USER_ACCESS_CHANGE',
  `target_user_id` BIGINT UNSIGNED NOT NULL,
  `access_change_type` ENUM('Add_Access','Remove_Access','Change_Role','Change_Permissions','Add_Facility_Assignment','Remove_Facility_Assignment','Change_Service_Module_Access','Other') NOT NULL,
  `requested_changes_json` JSON NOT NULL,
  `modified_approved_changes_json` JSON NULL,
  `reason_for_request` TEXT NOT NULL,
  PRIMARY KEY (`request_id`),
  CONSTRAINT `fk_access_change_request_details_request_id_request_categ` FOREIGN KEY (`request_id`, `request_category`) REFERENCES `governance_requests` (`request_id`, `request_category`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `fk_access_change_request_details_target_user_id` FOREIGN KEY (`target_user_id`) REFERENCES `users` (`user_id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `chk_acrd_category` CHECK (request_category = 'FACILITY_USER_ACCESS_CHANGE')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Facility User Access Change Request (UC-AGA-05/06)';

-- ---------------------------------------------------------------------
-- module_change_request_details: Facility Module Change Request (UC-FMG-04/05)
-- ---------------------------------------------------------------------
CREATE TABLE `module_change_request_details` (
  `request_id` BIGINT UNSIGNED NOT NULL,
  `request_category` ENUM('FACILITY_USER_ONBOARDING','FACILITY_USER_ACCESS_CHANGE','FACILITY_MODULE_CHANGE') NOT NULL DEFAULT 'FACILITY_MODULE_CHANGE',
  `target_module_id` BIGINT UNSIGNED NOT NULL,
  `module_change_type` ENUM('Add','Remove','Enable','Disable','Modify_Configuration') NOT NULL,
  `supporting_reason` TEXT NOT NULL,
  `modified_approved_config_json` JSON NULL,
  PRIMARY KEY (`request_id`),
  CONSTRAINT `fk_module_change_request_details_request_id_request_categ` FOREIGN KEY (`request_id`, `request_category`) REFERENCES `governance_requests` (`request_id`, `request_category`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `fk_module_change_request_details_target_module_id` FOREIGN KEY (`target_module_id`) REFERENCES `service_modules` (`module_id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `chk_mcrd_category` CHECK (request_category = 'FACILITY_MODULE_CHANGE')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Facility Module Change Request (UC-FMG-04/05)';

-- ---------------------------------------------------------------------
-- user_sessions: Active sessions and termination (Section 8, UC-ASS-04)
-- ---------------------------------------------------------------------
CREATE TABLE `user_sessions` (
  `session_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL COMMENT 'Display: User',
  `facility_id` BIGINT UNSIGNED NULL COMMENT 'Display: Facility (show unavailable if NULL)',
  `wah_service_app` ENUM('WAH4C','WAH4H','WAH4PCE','WAHrden_Portal') NOT NULL COMMENT 'Display: WAH Service/Application',
  `login_time` DATETIME NOT NULL COMMENT 'Display: Login Time',
  `last_activity` DATETIME NOT NULL COMMENT 'Display: Last Activity',
  `session_status` ENUM('Active','Terminated','Expired','Invalidated_By_Deactivation') NOT NULL DEFAULT 'Active' COMMENT 'Display: Session Status',
  `device_info` VARCHAR(255) NULL COMMENT 'Display: Device Information',
  `browser_info` VARCHAR(255) NULL COMMENT 'Display: Browser Information',
  `ip_address` VARCHAR(45) NULL COMMENT 'Display: IP Address (IPv4/IPv6)',
  `terminated_by_admin_id` BIGINT UNSIGNED NULL COMMENT 'WAH Central Administrator only (Section 8)',
  `terminated_at` DATETIME NULL,
  PRIMARY KEY (`session_id`),
  KEY `idx_sessions_user_status` (`user_id`, `session_status`),
  CONSTRAINT `fk_user_sessions_user_id` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `fk_user_sessions_facility_id` FOREIGN KEY (`facility_id`) REFERENCES `healthcare_facilities` (`facility_id`) ON DELETE SET NULL ON UPDATE RESTRICT,
  CONSTRAINT `fk_user_sessions_terminated_by_admin_id` FOREIGN KEY (`terminated_by_admin_id`) REFERENCES `users` (`user_id`) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT `chk_sessions_termination` CHECK ((session_status = 'Terminated' AND terminated_by_admin_id IS NOT NULL AND terminated_at IS NOT NULL) OR (session_status <> 'Terminated' AND terminated_by_admin_id IS NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Active sessions and termination (Section 8, UC-ASS-04)';

-- ---------------------------------------------------------------------
-- application_account_associations: Existing service account linkage where required (Figure XXXIIIb); mechanism unconfirmed
-- ---------------------------------------------------------------------
CREATE TABLE `application_account_associations` (
  `association_id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `external_service` ENUM('WAH4C','WAH4H','WAH4PCE') NOT NULL,
  `external_account_identifier` VARCHAR(255) NOT NULL,
  `linked_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `association_status` VARCHAR(30) NOT NULL,
  PRIMARY KEY (`association_id`),
  UNIQUE KEY `uk_external_account` (`external_service`, `external_account_identifier`),
  CONSTRAINT `fk_application_account_associatio_user_id` FOREIGN KEY (`user_id`) REFERENCES `users` (`user_id`) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Existing service account linkage where required (Figure XXXIIIb); mechanism unconfirmed';

-- =====================================================================
-- Seed: registered service modules (19).
-- No roles, permissions or role_permissions are seeded: Section 7 states the
-- questionnaire examples are not an authoritative role-permission matrix.
-- =====================================================================
-- (a) 13 confirmed active modules (Questionnaire Section 9). wah_service_domain is set
--     to WAH4C only where the WAHgyu UCDFD defines the module (ITR, Consultation, Dental);
--     the remainder stay NULL until the owning WAH service is confirmed.
INSERT INTO `service_modules` (`module_code`, `module_name`, `wah_service_domain`, `is_active`) VALUES
  ('PATIENT_ITR', 'Patient ITR', 'WAH4C', TRUE),
  ('CONSULTATION', 'Consultation', 'WAH4C', TRUE),
  ('ANIMAL_BITE', 'Animal Bite', NULL, TRUE),
  ('TUBERCULOSIS', 'Tuberculosis Module', NULL, TRUE),
  ('DENTAL', 'Dental', 'WAH4C', TRUE),
  ('MATERNAL_CARE', 'Maternal Care', NULL, TRUE),
  ('CHILD_CARE', 'Child Care', NULL, TRUE),
  ('ADOLESCENT', 'Adolescent', NULL, TRUE),
  ('NCD', 'NCD', NULL, TRUE),
  ('DEATH', 'Death Module', NULL, TRUE),
  ('NUTRITION', 'Nutrition', NULL, TRUE),
  ('MENTAL_HEALTH', 'Mental Health', NULL, TRUE),
  ('FAMILY_PLANNING', 'Family Planning', NULL, TRUE);

-- (b) WAHgyu (WAH4C) operational modules defined in the WAH4Clinic UCDFD
--     (WAHGYU-UC-07 to UC-12).
INSERT INTO `service_modules` (`module_code`, `module_name`, `wah_service_domain`, `is_active`) VALUES
  ('LAB_DIAGNOSTICS', 'Lab & Diagnostics', 'WAH4C', TRUE),
  ('MEDICATION_DISPENSING', 'Medication Dispensing', 'WAH4C', TRUE),
  ('APPOINTMENTS', 'Appointments', 'WAH4C', TRUE),
  ('HEALTH_INFO_EXCHANGE', 'Health Information Exchange', 'WAH4C', TRUE),
  ('PHILHEALTH_SERVICES', 'PhilHealth Services', 'WAH4C', TRUE),
  ('REPORTS', 'Reports', 'WAH4C', TRUE);
