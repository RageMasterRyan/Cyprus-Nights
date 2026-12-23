"""Puts the public lists into the private copy: what any visitor's phone can read, with the public key. One made-up admin is added."""
import json, os, subprocess, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
from muse_export import get

DB = os.environ.get("CNDB", "/var/lib/postgresql/cn-localdb"); PORT = os.environ.get("CNPORT", "54329"); ADMIN = "00000000-0000-4000-8000-000000000001"


def run(sql):
    r = subprocess.run(["psql", "-h", DB, "-p", PORT, "-U", "postgres", "-d", "cn0", "-q", "-At", "-v", "ON_ERROR_STOP=1"], input=sql, text=True, capture_output=True)
    if r.returncode: sys.exit(r.stderr[:800])
    return r.stdout.strip()


for t in ("venues", "acts", "fixtures", "events"):
    rows = get(t, "select=*&order=id")
    cols = run(f"select string_agg(quote_ident(column_name), ',' order by ordinal_position) from information_schema.columns where table_schema = 'public' and table_name = '{t}' and is_generated = 'NEVER'").split(",")
    use = ",".join(c for c in cols if c.strip('"') in rows[0]); body = json.dumps(rows, ensure_ascii=False).replace("\\u0000", ""); assert "$rows$" not in body
    run(f"set session_replication_role = replica; insert into public.{t} ({use}) select {use} from jsonb_populate_recordset(null::public.{t}, $rows${body}$rows$::jsonb) on conflict do nothing")
    print(t, len(rows))
run(f"""set session_replication_role = replica;
insert into auth.users (id, email) values ('{ADMIN}', 'admin@test.invalid') on conflict do nothing;
insert into public.profiles (id, username) values ('{ADMIN}', 'CyprusNights') on conflict do nothing;
insert into public.admins (user_id) values ('{ADMIN}') on conflict do nothing""")
