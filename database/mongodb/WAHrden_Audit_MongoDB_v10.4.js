// =====================================================================
// WAHrden_Audit_MongoDB_v10.4.js
// WAHrden v10.4 Central Audit & Activity Log Store (MongoDB 6.0+)
// Run: mongosh "<connection-uri>" WAHrden_Audit_MongoDB_v10.4.js
// Generated from the same definitions as WAHrden_Schema_v10.4.sql and the ERDs.
//
// Append-only audit trail for all 21 use cases (Questionnaire Sections 7 and 8):
// successful, denied and failed actions are all recorded. The API connects with
// the wahrdenAuditWriter role (insert + find only); no role grants update or
// remove on this collection. actor_user_id and facility_id are logical
// references to the MySQL schema, checked by the API (no cross-store FKs).
// IDs from MySQL must be written as Int32/Long (not Double).
// No TTL index: a retention period has not been specified.
// =====================================================================

const auditDb = db.getSiblingDB("wahrden_audit");

auditDb.createCollection("audit_logs", {
  validationLevel: "strict",
  validationAction: "error",
  validator: {
    "$and": [
      {
        "$jsonSchema": {
          "bsonType": "object",
          "required": [
            "actor_type",
            "use_case_code",
            "action_type",
            "affected_resource_type",
            "outcome",
            "created_at"
          ],
          "additionalProperties": false,
          "properties": {
            "_id": {
              "bsonType": "objectId",
              "description": "audit_id"
            },
            "actor_type": {
              "bsonType": "string",
              "enum": [
                "User",
                "External_Service",
                "System"
              ],
              "description": "System = WAHrden internal automation, e.g. 51-day inactivity"
            },
            "actor_user_id": {
              "bsonType": [
                "int",
                "long",
                "null"
              ],
              "description": "Logical reference to users.user_id"
            },
            "external_service_actor": {
              "bsonType": [
                "string",
                "null"
              ],
              "enum": [
                "WAH4C",
                "WAH4H",
                "WAH4PCE",
                null
              ],
              "description": "UC-IAL-03, UC-AGA-07"
            },
            "use_case_code": {
              "bsonType": "string",
              "pattern": "^UC-(IAL|ASS|AGA|FMG|OSO)-0[1-7]$"
            },
            "action_type": {
              "bsonType": "string",
              "minLength": 1
            },
            "affected_resource_type": {
              "bsonType": "string",
              "minLength": 1
            },
            "affected_resource_id": {
              "bsonType": [
                "int",
                "long",
                "null"
              ],
              "description": "Polymorphic; typed by affected_resource_type"
            },
            "facility_id": {
              "bsonType": [
                "int",
                "long",
                "null"
              ],
              "description": "Logical reference to healthcare_facilities.facility_id"
            },
            "outcome": {
              "bsonType": "string",
              "enum": [
                "Success",
                "Denied",
                "Failure"
              ],
              "description": "Denied and failed actions are logged (Sections 7, 8)"
            },
            "reason_or_context": {
              "bsonType": [
                "string",
                "null"
              ],
              "minLength": 1
            },
            "previous_state_json": {
              "bsonType": [
                "object",
                "null"
              ]
            },
            "resulting_state_json": {
              "bsonType": [
                "object",
                "null"
              ]
            },
            "created_at": {
              "bsonType": "date"
            }
          }
        }
      },
      {
        "$or": [
          {
            "actor_type": "User",
            "actor_user_id": {
              "$ne": null
            },
            "external_service_actor": null
          },
          {
            "actor_type": "External_Service",
            "external_service_actor": {
              "$ne": null
            }
          },
          {
            "actor_type": "System",
            "actor_user_id": null,
            "external_service_actor": null
          }
        ]
      }
    ]
  }
});

auditDb.audit_logs.createIndex({ created_at: -1 }, { name: "idx_audit_created" });
auditDb.audit_logs.createIndex({ use_case_code: 1, outcome: 1 }, { name: "idx_audit_usecase_outcome" });
auditDb.audit_logs.createIndex({ affected_resource_type: 1, affected_resource_id: 1 }, { name: "idx_audit_resource" });
auditDb.audit_logs.createIndex({ actor_user_id: 1, created_at: -1 }, { name: "idx_audit_actor_user" });
auditDb.audit_logs.createIndex({ facility_id: 1, created_at: -1 }, { name: "idx_audit_facility" });

// Append-only roles: no update, remove or drop privileges.
auditDb.createRole({
  role: "wahrdenAuditWriter",
  privileges: [{ resource: { db: "wahrden_audit", collection: "audit_logs" }, actions: ["insert", "find"] }],
  roles: []
});
auditDb.createRole({
  role: "wahrdenAuditReader",
  privileges: [{ resource: { db: "wahrden_audit", collection: "audit_logs" }, actions: ["find"] }],
  roles: []
});
