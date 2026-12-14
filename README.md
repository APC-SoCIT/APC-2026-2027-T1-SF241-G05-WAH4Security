<p align="center"><img src="docs/branding/WAH4Security_logo.png" alt="WAH4Security logo" width="160"></p>

# WAH4Security

Stored here are the files pertaining to the WAH4Security team's, TheseCAYA, project.

Due to the nature of TheseCAYA's requirements, two project repositories shall be linked in this repository.

Links to the projects:
WAHrden Admin Portal: https://github.com/APC-SoCIT/WAHrden-Administrative-Portal

SSO Login Page: pending (a first UI prototype of the SSO sign-in is included in [`app/wahrden-ui/`](app/wahrden-ui/))

Current baseline: **WAHrden v10.4** (locked 15 October 2026). Stack: Next.js portals, NestJS API / Policy Decision Point, MySQL 8.0, MongoDB audit store, Cloudflare + Apache2 edge.

## Where to find things

| Folder | What is in it |
| --- | --- |
| [`app/wahrden-ui/`](app/wahrden-ui/) | WAHrden front-end prototype (React + TypeScript), aligned with v10.4 |
| [`database/`](database/) | `mysql/` schema (19 tables), `mongodb/` audit store, `tests/` constraint and validator tests |
| [`diagrams/`](diagrams/) | `use-case/` (12 UCDs), `activity-swimlane/` (21 swimlanes by module), `erd/`, `c4/` (levels 1 to 4). Each diagram has `.puml` source, `.png` and `.svg` |
| [`docs/`](docs/) | `branding/` (logo), `final-paper/` (v10.4 alignment, UCDFD amendments, deliverables guide) and the course folders `CSPROJ`, `INTSDEV`, `MSYADD1`, `PROJMAN` |
| [`scripts/`](scripts/) | Generators for the UCDs and the ERD / MySQL / MongoDB files, and the PlantUML label linter |
| [`archive/`](archive/) | Earlier drafts and superseded files, kept for history only |

Start with [`docs/final-paper/v10.4_Deliverables_Guide.md`](docs/final-paper/v10.4_Deliverables_Guide.md) for the figure-by-figure map and the locked team decisions.

## Run the UI prototype

```bash
cd app/wahrden-ui
npm install
npm run dev
```

Then open http://localhost:5173 (Node 18 or newer). The prototype uses demo data and has no real authentication.

Views: SSO sign-in, governance overview, module registry for WAH4Clinic and WAH4Hospital, user access, role permissions (RBAC), approval queue, sessions and audit log.

Design token values were sampled from screenshots of the Figma file, so they are approximations until the official tokens are applied. See [`app/wahrden-ui/docs/DESIGN-TOKENS.md`](app/wahrden-ui/docs/DESIGN-TOKENS.md) and [`app/wahrden-ui/README.md`](app/wahrden-ui/README.md).

## Deploy the UI to Vercel

In Vercel choose **Add New, Project**, import this repository, and set **Root Directory** to `app/wahrden-ui`. The build settings come from `app/wahrden-ui/vercel.json` (framework Next.js, build `npm run build`). If the project still has an Output Directory override of `dist` or the framework preset "Other" in Settings, clear it so Vercel uses the Next.js defaults. The existing `WAHRDEN_API_URL` variable keeps working; `NEXT_PUBLIC_WAHRDEN_API_URL` is the same setting under the name Next.js uses. Each push to a branch gets its own preview link; pushes to `main` update the production link.

## Regenerate the database files and diagrams

```bash
python3 scripts/ERD_and_schema_generator.py <output_dir>   # ERD .puml, MySQL DDL, MongoDB script
python3 scripts/UCD_generator.py <output_dir>              # use-case diagram .puml files
python3 scripts/activity_label_linter.py <files.puml>      # PlantUML label check
java -DPLANTUML_LIMIT_SIZE=16384 -jar plantuml.jar -tpng <file>.puml   # render a diagram
```
