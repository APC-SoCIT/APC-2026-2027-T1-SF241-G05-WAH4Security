"""Emulates MongoDB's $jsonSchema + query-operator validator for audit_logs.
bsonType is mapped to JSON Schema types; int/long -> integer, date -> tagged string,
objectId -> tagged string. The $or actor rule is evaluated with MongoDB null semantics
(field: null matches null OR missing; $ne: null requires present and non-null)."""
import json, sys, copy
import jsonschema

v = json.load(open(sys.argv[1]))
schema = copy.deepcopy(v["$and"][0]["$jsonSchema"])
rule = v["$and"][1]["$or"]

MAP = {"object": "object", "string": "string", "int": "integer", "long": "integer",
       "null": "null", "date": "string", "objectId": "string"}


def conv(node):
    if isinstance(node, dict):
        out = {}
        for k, val in node.items():
            if k == "bsonType":
                ts = val if isinstance(val, list) else [val]
                mapped = sorted(set(MAP[t] for t in ts))
                out["type"] = mapped[0] if len(mapped) == 1 else mapped
            elif k == "description":
                continue
            else:
                out[k] = conv(val)
        return out
    if isinstance(node, list):
        return [conv(x) for x in node]
    return node


js = conv(schema)


def match_cond(doc, cond):
    for f, c in cond.items():
        val = doc.get(f, None)
        if isinstance(c, dict) and "$ne" in c:
            if c["$ne"] is None and (f not in doc or doc[f] is None):
                return False
        elif c is None:
            if val is not None:
                return False
        elif val != c:
            return False
    return True


def valid(doc):
    try:
        jsonschema.validate(doc, js)
    except jsonschema.ValidationError as e:
        return False, e.message[:80]
    if not any(match_cond(doc, c) for c in rule):
        return False, "actor rule ($or) failed"
    return True, ""


base = {"_id": "oid", "use_case_code": "UC-AGA-07", "action_type": "AUTHORIZE",
        "affected_resource_type": "service_access", "outcome": "Denied", "created_at": "date"}
cases = [
    ("OK external service actor (WAH4PCE, UC-AGA-07 Denied)", True,
     {**base, "actor_type": "External_Service", "external_service_actor": "WAH4PCE"}),
    ("OK user actor (UC-ASS-04 session termination)", True,
     {**base, "actor_type": "User", "actor_user_id": 2, "use_case_code": "UC-ASS-04",
      "action_type": "TERMINATE_SESSION", "affected_resource_type": "user_session",
      "affected_resource_id": 1, "facility_id": 1, "outcome": "Success",
      "previous_state_json": {"session_status": "Active"}, "resulting_state_json": {"session_status": "Terminated"}}),
    ("OK system actor (UC-IAL-02 51-day inactivity)", True,
     {**base, "actor_type": "System", "use_case_code": "UC-IAL-02", "action_type": "AUTO_INACTIVATE",
      "affected_resource_type": "user", "affected_resource_id": 7, "outcome": "Success"}),
    ("REJECT old name WAH4PC", False,
     {**base, "actor_type": "External_Service", "external_service_actor": "WAH4PC"}),
    ("REJECT User actor without actor_user_id", False, {**base, "actor_type": "User"}),
    ("REJECT System actor with a user id", False, {**base, "actor_type": "System", "actor_user_id": 3}),
    ("REJECT bad use case code", False,
     {**base, "actor_type": "System", "use_case_code": "UC-XYZ-99"}),
    ("REJECT outcome outside Success/Denied/Failure", False,
     {**base, "actor_type": "System", "outcome": "Pending"}),
    ("REJECT missing created_at", False,
     {k: v for k, v in {**base, "actor_type": "System"}.items() if k != "created_at"}),
    ("REJECT unknown extra field", False, {**base, "actor_type": "System", "patient_name": "x"}),
    ("REJECT id written as double", False, {**base, "actor_type": "User", "actor_user_id": 2.5}),
]
fails = 0
for name, expect, doc in cases:
    ok, why = valid(doc)
    status = "PASS" if ok == expect else "UNEXPECTED"
    fails += status != "PASS"
    print(f"{status:10} | {name}{'  -> ' + why if why else ''}")
print("ALL_OK" if fails == 0 else f"{fails} unexpected")
