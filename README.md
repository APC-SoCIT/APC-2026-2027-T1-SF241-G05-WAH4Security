# WAH4Security

Stored here are the files pertaining to the WAH4Security team's, TheseCAYA, project. 

Due to the nature of TheseCAYA's requirements, two project repositories shall be linked in this repository.

Links to the projects:
WAHrden Admin Portal — https://github.com/APC-SoCIT/WAHrden-Administrative-Portal

SSO Login Page — pending (a first UI prototype of the SSO sign-in is included in [`wahrden-ui/`](wahrden-ui/))

## WAHrden UI prototype

[`wahrden-ui/`](wahrden-ui/) holds the initial UI/UX foundation for the centralized WAHrden platform, built from the WAH Batch 2 UI Guidelines (Figma). It is a front-end prototype with demo data and no real authentication.

Views: SSO sign-in, governance overview, module registry for WAH4Clinic, WAH4Hospital and WAH4PCE, user access, role permissions (RBAC), approval queue, sessions and audit log.

Run it:

```bash
cd wahrden-ui
npm install
npm run dev
```

Design token values were sampled from screenshots of the Figma file, so they are approximations until the official tokens are applied. See [`wahrden-ui/docs/DESIGN-TOKENS.md`](wahrden-ui/docs/DESIGN-TOKENS.md) and [`wahrden-ui/README.md`](wahrden-ui/README.md).
