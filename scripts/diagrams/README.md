# Diagrams

The two PNGs in `docs/diagrams/` are generated with Graphviz (`brew install graphviz`).

**Database schema** (`wahrden-db-schema.png`) is read from the live Neon dev schema. The read is read-only and prints counts only, never the connection string.

```bash
node --env-file=.env scripts/diagrams/introspect-schema.cjs /tmp/wahrden-schema.json
python3 scripts/diagrams/erd.py /tmp/wahrden-schema.json /tmp/wahrden-erd.dot
dot -Tpng -Gdpi=110 /tmp/wahrden-erd.dot -o docs/diagrams/wahrden-db-schema.png
dot -Tsvg /tmp/wahrden-erd.dot -o docs/diagrams/wahrden-db-schema.svg
```

Run these from the repository root: `erd.py` counts the files in `migrations/`. If a migration adds a table, add it to a group in `erd.py` (the script stops and names any table left out).

**Architecture** (`wahrden-backend-architecture.png`) is maintained by hand in `architecture.dot`. Update the module statuses there when a use case is built.

```bash
dot -Tpng -Gdpi=110 scripts/diagrams/architecture.dot -o docs/diagrams/wahrden-backend-architecture.png
```
