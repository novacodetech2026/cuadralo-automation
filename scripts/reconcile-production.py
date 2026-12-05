"""Emit the reviewed atomic SQL for the audited Dec 5 production baseline.
Not a generic migration runner. Run only after checking the production ledger.
Existing history is never renamed/rewritten; missing entries use repository versions.
"""
from pathlib import Path
root = Path(__file__).resolve().parents[1] / 'supabase/migrations'
versions = ['20261205192523', '20261204000000', '20261209000000',
            '20261210000000', '20261211000000', '20261212000000',
            '20261214000000', '20261215000000']
print('BEGIN;')
for version in versions:
    path = next(root.glob(version + '_*.sql'))
    name = path.stem[len(version)+1:]
    sql = path.read_text()
    print(sql)
    # Fail on an already-applied version instead of silently replaying it.
    quote = lambda s: "'" + s.replace("'", "''") + "'"
    print('INSERT INTO supabase_migrations.schema_migrations(version,name,statements) VALUES ('
          + quote(version) + ',' + quote(name) + ',ARRAY[' + quote(sql) + ']);')
print("NOTIFY pgrst, 'reload schema';\nCOMMIT;")
