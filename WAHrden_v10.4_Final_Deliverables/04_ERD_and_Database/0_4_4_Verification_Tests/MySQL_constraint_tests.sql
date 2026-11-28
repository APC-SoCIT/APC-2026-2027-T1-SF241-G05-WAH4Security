USE `wahrden`;
-- positive fixtures
INSERT INTO users (first_name,middle_name,last_name,suffix,email_address,contact_number,position_job_title,sex,birthday)
VALUES ('Ana','Reyes','Cruz','N/A','ana@example.ph','+639171234567','Nurse','Female','1990-01-15'),
       ('Ben','Santos','Lim','Jr.','ben@example.ph','09181234567','Admin','Male','1985-05-02');
INSERT INTO healthcare_facilities (facility_name,facility_code,facility_type,lgu_municipality,province,region,facility_status)
VALUES ('RHU Test','RHU-001','RHU','Test LGU','Test Prov','Region X','Active');
INSERT INTO roles (role_name,role_scope) VALUES ('Facility Nurse','Service_User');
INSERT INTO permissions (permission_code,permission_name,module_id,action_type) VALUES ('CONSULT_VIEW','View consultation',2,'View');
INSERT INTO user_facility_assignments (user_id,facility_id,assigned_by_admin_id) VALUES (1,1,2);
INSERT INTO governance_requests (request_category,facility_id,requested_by_user_id) VALUES ('FACILITY_USER_ONBOARDING',1,2);
INSERT INTO onboarding_request_details (request_id,employee_name,email_address,contact_number,position_job_title,professional_role,requested_role_id,reason_for_request,requested_effective_date)
VALUES (1,'Carl Dela Cruz','carl@example.ph','09170000000','Midwife','Midwife',1,'New hire','2026-11-01');
INSERT INTO onboarding_requested_modules VALUES (1,2);
INSERT INTO onboarding_requested_permissions VALUES (1,1);
UPDATE governance_requests SET request_status='Approved', reviewed_by_admin_id=2, reviewed_at=NOW() WHERE request_id=1;
INSERT INTO user_access_assignments (user_facility_id,role_id,assigned_by_admin_id,source_request_id) VALUES (1,1,2,1);
INSERT INTO user_assignment_permissions (assignment_id,permission_id,override_type,set_by_admin_id) VALUES (1,1,'Grant',2);
INSERT INTO facility_module_availabilities (facility_id,module_id,availability_status,configured_by_admin_id) VALUES (1,2,'Enabled',2);
INSERT INTO user_sessions (user_id,facility_id,wah_service_app,login_time,last_activity) VALUES (1,1,'WAH4C',NOW(),NOW());
UPDATE user_sessions SET session_status='Terminated', terminated_by_admin_id=2, terminated_at=NOW() WHERE session_id=1;
INSERT INTO application_account_associations (user_id,external_service,external_account_identifier,association_status) VALUES (1,'WAH4H','H-778','Linked');
INSERT INTO user_professional_profiles (user_id,designation,employer,accreditation_number,prc_number) VALUES (1,'Nurse II','RHU Test','ACC-123','0123456');
INSERT INTO user_sessions (user_id,wah_service_app,login_time,last_activity) VALUES (1,'WAH4PCE',NOW(),NOW());
SELECT 'POSITIVE_OK' AS result, (SELECT COUNT(*) FROM service_modules) AS modules, (SELECT COUNT(*) FROM user_sessions) AS sessions;
