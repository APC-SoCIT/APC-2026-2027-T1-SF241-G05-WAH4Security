import os, sys

OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)

STYLE = """' ===== WAHrden v10.4 shared UCD style (identical in all 12 files) =====
left to right direction
skinparam defaultFontName Arial
skinparam defaultFontSize 13
skinparam shadowing false
skinparam backgroundColor #FFFFFF
skinparam titleFontName Arial
skinparam titleFontSize 16
skinparam titleFontStyle bold
skinparam nodesep 45
skinparam ranksep 90
skinparam packageStyle rectangle
skinparam actor {
  BorderColor #555555
  BackgroundColor #FFFFFF
  FontSize 13
}
skinparam actor<<external system>> {
  BorderColor #8C5A2F
  BackgroundColor #FBF3EA
  StereotypeFontColor #8C5A2F
  StereotypeFontSize 10
}
skinparam usecase {
  BorderColor #2F5B8C
  BackgroundColor #FFFFFF
  FontSize 13
}
skinparam rectangle {
  BorderColor #333333
  BackgroundColor #FFFFFF
  FontStyle bold
  FontSize 13
}
skinparam arrow {
  Color #333333
  FontSize 11
  FontColor #333333
}
skinparam legend {
  BackgroundColor #FFF9DB
  BorderColor #D6B656
  FontSize 12
}
' ======================================================================
"""

HUMANS = {
    "CA": 'actor "WAH Central\\nAdministrator" as CA',
    "FA": 'actor "Facility\\nAdministrator" as FA',
    "SU": 'actor "WAH Service\\nUser" as SU',
}
EXTERNALS = """' --- External system actors (RIGHT of boundary) ---
actor "WAH4Clinic\\n(WAH4C)" as WAH4C <<external system>>
actor "WAH4Hospital\\n(WAH4H)" as WAH4H <<external system>>
actor "WAH4PCE\\n(External\\nInteroperability Service)" as WAH4PCE <<external system>>
"""


def diagram(fname, title, note, box, ucs, humans, left, right_block=""):
    """ucs: list of (alias, label). left: list of (actor, alias)."""
    lines = [f"@startuml {fname}", STYLE]
    lines.append(f"title {title}\n")
    lines.append("legend top left")
    lines += note.split("\n")
    lines.append("endlegend\n")
    lines.append("' --- Human actors (LEFT of boundary) ---")
    for h in humans:
        lines.append(HUMANS[h])
    if right_block:
        lines.append("")
        lines.append(EXTERNALS)
    lines.append(f'rectangle "{box}" as SYS {{')
    for a, lbl in ucs:
        lines.append(f'  usecase "{lbl}" as {a}')
    lines.append("}\n")
    if left:
        lines.append("' --- Left connections: Actor --> (UseCase) ---")
        for actor, uc in left:
            lines.append(f"{actor} --> {uc}")
    if right_block:
        lines.append("")
        lines.append("' --- Right connections: (UseCase) <-- / -- ExternalActor ---")
        lines.append(right_block.rstrip())
    lines.append("@enduml\n")
    with open(os.path.join(OUT, fname + ".puml"), "w") as f:
        f.write("\n".join(lines))


EXT = ["WAH4C", "WAH4H", "WAH4PCE"]

# ---------- 00 High level (Figure VIIIa) ----------
diagram(
    "00_High_Level_WAHrden",
    "WAHrden — High Level Use-Case Diagram",
    "High-level view of the v10.4 functional architecture. Only the five approved\n"
    "functional modules are shown. Submodules and individual use cases are omitted.\n"
    "External WAH services (right) interact with Modules 1 and 3 only.",
    "WAHrden",
    [("M1", "Module 1 (IAL):\\nGovern User Identity & Accounts"),
     ("M2", "Module 2 (ASS):\\nAuthenticate Users & Secure Sessions"),
     ("M3", "Module 3 (AGA):\\nGovern User Access & Authorize Services"),
     ("M4", "Module 4 (FMG):\\nGovern Facilities & Configure Modules"),
     ("M5", "Module 5 (OSO):\\nMonitor Operations & Security")],
    ["CA", "SU", "FA"],
    [("CA", "M1"), ("CA", "M2"), ("CA", "M3"), ("CA", "M4"), ("CA", "M5"),
     ("SU", "M1"), ("SU", "M2"),
     ("FA", "M3"), ("FA", "M4")],
    "\n".join(x for e in EXT for x in (f"M1 -- {e}", f"M3 <-- {e}")),
)

# ---------- 01 Module 1 (Figure VIIIb) ----------
diagram(
    "01_Governing_User_Identity_Accounts",
    "WAHrden — Module 1 (IAL): Governing User Identity & Accounts",
    "Module 1 contains no named submodules.\n"
    "WAH4C, WAH4H and WAH4PCE participate in UC-IAL-03 as supporting actors only.",
    "Governing User Identity & Accounts",
    [("IAL01", "UC-IAL-01:\\nCreate User Account"),
     ("IAL02", "UC-IAL-02:\\nChange User Account Status"),
     ("IAL03", "UC-IAL-03:\\nUpdate Own Profile")],
    ["CA", "SU"],
    [("CA", "IAL01"), ("CA", "IAL02"), ("SU", "IAL03")],
    "\n".join([f'IAL03 -- {e} : "profile interaction"' for e in EXT]),
)

# ---------- 02 Module 2 (Figure VIIId) ----------
diagram(
    "02_Authenticating_Users_Securing_Sessions",
    "WAHrden — Module 2 (ASS): Authenticating Users & Securing Sessions",
    "Module-level overview. The direct module use case is shown together with\n"
    "the named submodule. The detailed UC-ASS-01 through UC-ASS-03 use cases\n"
    "are defined in the separate Submodule 2.1 (ACM) UCD.",
    "Authenticating Users & Securing Sessions",
    [("ACM", "Submodule 2.1 (ACM):\\nAuthentication & Credential Management"),
     ("ASS04", "UC-ASS-04:\\nTerminate Active Session")],
    ["SU", "CA"],
    [("SU", "ACM"), ("CA", "ASS04")],
)

# ---------- 02_1 Submodule 2.1 (Figure VIIIc) ----------
diagram(
    "02_1_Authenticating_and_Managing_of_Credentials",
    "WAHrden — Submodule 2.1 (ACM): Authentication & Credential Management",
    "Authentication does not itself grant authorization to participating-service\n"
    "functions; runtime authorization is handled by UC-AGA-07.",
    "Authentication & Credential Management",
    [("ASS01", "UC-ASS-01:\\nChange Authentication Credential"),
     ("ASS02", "UC-ASS-02:\\nRecover Account Access"),
     ("ASS03", "UC-ASS-03:\\nAuthenticate User")],
    ["SU"],
    [("SU", "ASS01"), ("SU", "ASS02"), ("SU", "ASS03")],
)

# ---------- 03 Module 3 (Figure VIIIe) ----------
diagram(
    "03_Governing_User_Access_Authorizing_Services",
    "WAHrden — Module 3 (AGA): Governing User Access & Authorizing Services",
    "Module-level overview. The module is composed of three named submodules.\n"
    "The detailed UC-AGA-01 through UC-AGA-07 use cases are defined in the\n"
    "corresponding submodule UCDs.",
    "Governing User Access & Authorizing Services",
    [("AMA", "Submodule 3.1 (AMA):\\nAccess Model & Assignment"),
     ("ARG", "Submodule 3.2 (ARG):\\nAccess Request Governance"),
     ("RTA", "Submodule 3.3 (RTA):\\nRuntime Authorization")],
    ["CA", "FA"],
    [("CA", "AMA"), ("CA", "ARG"), ("FA", "ARG")],
    "\n".join([f"RTA <-- {e}" for e in EXT]),
)

# ---------- 03_1 Submodule 3.1 (Figure VIIIf) ----------
diagram(
    "03_1_Access_Model_Assignment",
    "WAHrden — Submodule 3.1 (AMA): Access Model & Assignment",
    "Role/permission configuration and user-access assignment are\n"
    "explicitly separate responsibilities in v10.4.",
    "Access Model & Assignment",
    [("AGA01", "UC-AGA-01:\\nConfigure Roles and Permissions"),
     ("AGA02", "UC-AGA-02:\\nAssign User Access")],
    ["CA"],
    [("CA", "AGA01"), ("CA", "AGA02")],
)

# ---------- 03_2 Submodule 3.2 (Figure VIIIg) ----------
diagram(
    "03_2_Access_Request_Governance",
    "WAHrden — Submodule 3.2 (ARG): Access Request Governance",
    "v10.4 treats request submission and centralized review/decision as separate\n"
    "actor goals. Approval does not itself create an account or execute an\n"
    "access assignment.",
    "Access Request Governance",
    [("AGA03", "UC-AGA-03:\\nRequest Facility User Onboarding"),
     ("AGA05", "UC-AGA-05:\\nRequest Facility User Access Change"),
     ("AGA04", "UC-AGA-04:\\nReview Facility User Onboarding Request"),
     ("AGA06", "UC-AGA-06:\\nReview Facility User Access Change Request")],
    ["FA", "CA"],
    [("FA", "AGA03"), ("FA", "AGA05"), ("CA", "AGA04"), ("CA", "AGA06")],
)

# ---------- 03_3 Submodule 3.3 (Figure VIIIh) ----------
diagram(
    "03_3_Runtime_Authorization",
    "WAHrden — Submodule 3.3 (RTA): Runtime Authorization",
    "Runtime authorization evaluates the applicable combined context.\n"
    "v10.4 keeps this process separate from authentication and from direct\n"
    "user-access assignment. Each external service submits an authorization\n"
    "request and enforces the returned Authorized / Denied decision in its own domain.\n"
    "If the context cannot be established, no Authorized decision is returned.",
    "Runtime Authorization",
    [("AGA07", "UC-AGA-07:\\nAuthorize Service Access")],
    [],
    [],
    "\n".join([f"AGA07 <-- {e}" for e in EXT]),
)

# ---------- 04 Module 4 (Figure VIIIk) ----------
diagram(
    "04_Facility_Module_Governance",
    "WAHrden — Module 4 (FMG): Governing Facilities & Configuring Modules",
    "Module-level overview. The module is composed of two named submodules.\n"
    "The detailed UC-FMG-01 through UC-FMG-05 use cases are defined in the\n"
    "corresponding submodule UCDs.",
    "Governing Facilities & Configuring Modules",
    [("FAD", "Submodule 4.1 (FA):\\nFacility Administration"),
     ("MAG", "Submodule 4.2 (MAG):\\nModule Availability Governance")],
    ["CA", "FA"],
    [("CA", "FAD"), ("CA", "MAG"), ("FA", "MAG")],
)

# ---------- 04_1 Submodule 4.1 (Figure VIIIi) ----------
diagram(
    "04_1_Facility_Administration",
    "WAHrden — Submodule 4.1 (FA): Facility Administration",
    "v10.4 keeps facility onboarding and facility-information maintenance separate.",
    "Facility Administration",
    [("FMG01", "UC-FMG-01:\\nOnboard Healthcare Facility"),
     ("FMG02", "UC-FMG-02:\\nUpdate Facility Information")],
    ["CA"],
    [("CA", "FMG01"), ("CA", "FMG02")],
)

# ---------- 04_2 Submodule 4.2 (Figure VIIIj) ----------
diagram(
    "04_2_Module_Availability_Governance",
    "WAHrden — Submodule 4.2 (MAG): Module Availability Governance",
    "v10.4 keeps direct module configuration separate from governed request/review.\n"
    "Submission does not itself change module availability.",
    "Module Availability Governance",
    [("FMG03", "UC-FMG-03:\\nConfigure Facility Module Availability"),
     ("FMG05", "UC-FMG-05:\\nReview Facility Module Change Request"),
     ("FMG04", "UC-FMG-04:\\nRequest Facility Module Change")],
    ["CA", "FA"],
    [("CA", "FMG03"), ("CA", "FMG05"), ("FA", "FMG04")],
)

# ---------- 05 Module 5 (Figure VIIIl) ----------
diagram(
    "05_Operational_Security_Oversight",
    "WAHrden — Module 5 (OSO): Monitoring Operations & Security",
    "Module 5 contains no named submodules in v10.4.\n"
    "Interactive review and report generation remain separate actor goals.\n"
    "No explicit «include» or «extend» relationship is defined.",
    "Monitoring Operations & Security",
    [("OSO01", "UC-OSO-01:\\nReview Operational & Security Information"),
     ("OSO02", "UC-OSO-02:\\nGenerate Operational Report")],
    ["CA"],
    [("CA", "OSO01"), ("CA", "OSO02")],
)
print("ok")
