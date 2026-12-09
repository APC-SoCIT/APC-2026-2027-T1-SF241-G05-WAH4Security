"""Renders the schema JSON from introspect-schema.cjs as a Graphviz ERD (see scripts/diagrams/README.md)."""
import json, sys, html, collections, glob, datetime
d = json.load(open(sys.argv[1]))
out = sys.argv[2]
ACTOR = {'created_by','updated_by','granted_by','revoked_by','added_by','changed_by','reviewed_by','fulfilled_by',
         'ended_by','started_by','deactivated_by','status_changed_by','actor_user_id'}
groups = [
  ('Identity, credentials & sessions  (IAL / ASS)', '#E8F0FE', '#1A56DB', ['users','user_credentials','user_sessions','account_activation_links','policy_acceptances','user_professional_profiles','verification_challenges','participating_services','service_api_credentials']),
  ('Global catalog  (AGA · AMA, UC-AGA-01)', '#E6F4EA', '#137333', ['roles','permissions','role_permissions','modules']),
  ('Facilities & module availability  (FMG)', '#FEF7E0', '#B06000', ['facilities','facility_type_modules','facility_modules','facility_module_history']),
  ('Facility-scoped access  (AGA · AMA, decision 14)', '#F3E8FD', '#7B1FA2', ['user_facilities','access_assignments','assignment_permission_overrides','administrative_assignments','facility_grantable_roles','facility_grantable_permissions']),
  ('Governance requests  (AGA · ARG, FMG · MAG)', '#FCE8E6', '#C5221F', ['access_requests','access_request_items','module_change_requests']),
  ('Audit outbox  (relayed to MongoDB)', '#F1F3F4', '#5F6368', ['outbox_events']),
]
N_TABLES = len(set(c['table_name'] for c in d['cols']))
missing = set(c['table_name'] for c in d['cols']) - {t for g in groups for t in g[3]}
if missing: sys.exit(f'tables not in any group (add them to erd.py): {sorted(missing)}')
N_MIGRATIONS = len(glob.glob('migrations/*.sql'))
TODAY = datetime.date.today().isoformat()
cols = collections.defaultdict(list)
for c in d['cols']: cols[c['table_name']].append(c)
pk = collections.defaultdict(set)
for r in d['pks']: pk[r['table_name']].add(r['column_name'])
fk = {(r['table_name'], r['column_name']): r['ref_table'] for r in d['fks']}
short = {'timestamp with time zone':'timestamptz','integer':'int','bigint':'bigint','boolean':'bool','text':'text','uuid':'uuid','jsonb':'jsonb','citext':'citext'}
L = ['digraph ERD {', 'graph [rankdir=RL, splines=ortho, nodesep=0.5, ranksep=1.4, fontname="Helvetica", pad=0.4, newrank=true,',
     f'label=<<FONT POINT-SIZE="26"><B>WAHrden — PostgreSQL schema</B></FONT><BR/><FONT POINT-SIZE="13" COLOR="#555555">{N_TABLES} tables · {N_MIGRATIONS} migrations · PostgreSQL 18 on Neon (dev &amp; production branches) · generated from the live dev schema, {TODAY}</FONT><BR/><FONT POINT-SIZE="12" COLOR="#555555">PK = primary key · FK = foreign key · lines join a table to the table it references (crow’s foot on the referencing side) · grey <I>→ users</I> = who-did-it columns (arrows omitted for readability) · ? = nullable</FONT>>, labelloc=t];',
     'node [shape=plain, fontname="Helvetica"]; edge [color="#555555", arrowsize=0.7, penwidth=1.1];']
for gi,(title,bg,fg,tables) in enumerate(groups):
  L.append(f'subgraph cluster_{gi} {{ label=<<B>{html.escape(title)}</B>>; fontsize=15; fontcolor="{fg}"; style="rounded,filled"; fillcolor="{bg}"; color="{fg}"; penwidth=1.5; margin=14;')
  for t in tables:
    rows = [f'<TR><TD COLSPAN="3" BGCOLOR="{fg}"><FONT COLOR="white" POINT-SIZE="14"><B>{t}</B></FONT></TD></TR>']
    for c in cols[t]:
      n = c['column_name']; ty = short.get(c['type'], c['type'])
      key = 'PK' if n in pk[t] else ''
      ref = fk.get((t,n))
      if ref and n in ACTOR and ref=='users':
        note = '<FONT COLOR="#999999"><I>→ users</I></FONT>'
      elif ref:
        key = (key+' FK').strip(); note = f'<FONT COLOR="{fg}">→ {ref}</FONT>'
      else: note = ''
      nn = '' if c['is_nullable']=='NO' else '?'
      name = f'<B>{n}</B>' if 'PK' in key else n
      rows.append(f'<TR><TD ALIGN="LEFT" PORT="{n}">{('<FONT POINT-SIZE="11" COLOR="#B3261E">'+key+'</FONT>') if key else ' '}</TD><TD ALIGN="LEFT"><FONT POINT-SIZE="11">{name}</FONT></TD><TD ALIGN="LEFT"><FONT POINT-SIZE="10" COLOR="#555555">{html.escape(ty)}{nn} {note}</FONT></TD></TR>')
    L.append(f'"{t}" [label=<<TABLE BORDER="1" CELLBORDER="0" CELLSPACING="0" CELLPADDING="3" BGCOLOR="white" COLOR="{fg}">{"".join(rows)}</TABLE>>];')
  L.append('}')
seen=set()
for (t,n),ref in fk.items():
  if n in ACTOR and ref=='users': continue
  if (t,ref) in seen: continue
  seen.add((t,ref))
  L.append(f'"{t}" -> "{ref}" [dir=back, arrowtail=crow, arrowhead=none];')
enum_rows = ''.join(f'<TR><TD ALIGN="LEFT"><B>{e["typname"]}</B></TD><TD ALIGN="LEFT">{html.escape(e["labels"])}</TD></TR>' for e in d['enums'])
L.append(f'"enums" [label=<<TABLE BORDER="1" CELLBORDER="0" CELLSPACING="0" CELLPADDING="3" BGCOLOR="white" COLOR="#444444"><TR><TD COLSPAN="2" BGCOLOR="#444444"><FONT COLOR="white"><B>Enum types</B></FONT></TD></TR>{enum_rows}</TABLE>>];')
L.append('}')
open(out,'w').write('\n'.join(L))
