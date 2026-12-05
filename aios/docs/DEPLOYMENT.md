# Installation and deployment

## What you need

- Python 3.13 (3.11+ works), PostgreSQL 16, Node.js 20+.
- No AI credentials. They are optional everywhere; see
  [INTEGRATIONS.md](INTEGRATIONS.md).

## Local install

```bash
# 1. database
createdb aios && createuser aios --pwprompt     # or use docker-compose below

# 2. backend
cd aios/backend
python3 -m venv .venv && ./.venv/bin/pip install -r requirements.txt
cp ../.env.example ../.env     # then edit it

export DATABASE_URL=postgresql+psycopg://aios:aios@127.0.0.1:5432/aios
./.venv/bin/python scripts/manage.py init \
    --owner-email you@example.com --owner-password "a-long-password"
./.venv/bin/python scripts/manage.py seed        # optional demo data
./.venv/bin/python -m uvicorn app.main:app --port 8000

# 3. frontend
cd ../frontend
npm install
npm run dev        # http://localhost:3000, proxies /api to port 8000
```

`init` creates the schema, loads the 53 agents and 7 departments, installs the
5 workflows (disabled), registers the integration catalogue and creates the
owner. It is idempotent — run it again after a change to the catalogue.

`seed` loads demonstration data. **Every row it writes is labelled
`seed_sample`** and the competitors are named "rename me" on purpose.

## The management CLI

```bash
python scripts/manage.py init    [--owner-email --owner-password]
python scripts/manage.py seed    [--days 60] [--slug]
python scripts/manage.py run     <workflow_key> [--force]
python scripts/manage.py report  [--kind daily|weekly|monthly]
python scripts/manage.py scan                 # security scan
python scripts/manage.py status               # health, budget, agents
python scripts/manage.py gen-migration        # regenerate 001_init.sql
```

## Tests

```bash
cd aios/backend
DATABASE_URL=postgresql+psycopg://aios:aios@127.0.0.1:5432/aios \
  ./.venv/bin/python -m pytest -q
```

167 tests covering the agent catalogue and contract, competitive scoring,
budgets and hard stops, analysis, memory and retrieval, the tool registry and
its refusals, the API surface, workflow execution, and the security rules.
They truncate the tables they use, so point them at a scratch database, not
your working one.

## Docker

```bash
cd aios
docker compose up -d db          # PostgreSQL 16 with pgvector available
docker compose up --build        # db + api + web
```

The compose file is for local work. It uses development defaults and is not a
production deployment.

## Production checklist

Before anything is reachable from the internet:

1. `ENV=prod`, `DEBUG=false` — the app refuses to start otherwise.
2. `JWT_SECRET` — generate one **per environment** and never commit it:

   ```
   openssl rand -hex 32
   ```

   Anyone holding it can forge a token for any account, so a staging secret
   does not belong in production. Outside dev the app refuses to start on the
   built-in dev value, on the `.env.example` placeholder, or on anything
   shorter than 32 characters. Changing it signs everyone out, which is also
   how you revoke every live token at once.
3. `ALLOW_BOOTSTRAP_OWNER=false` — the default; leave it alone unless you
   must create the owner over HTTP, then turn it off again at once.
4. `CORS_ORIGINS` — the exact origins the dashboard is served from, each with
   its scheme and any non-default port, comma separated:

   ```
   CORS_ORIGINS=https://os.elegantbaby.qa
   ```

   Never `*`: that lets any site on the internet make authenticated calls from
   a signed-in browser. Outside dev the app refuses to start on `*` or on an
   empty list. This is the one line on this list only you can fill in — it is
   your domain, and nothing can guess it.
5. TLS terminating in front of both services.
6. `HARD_STOP_ON_BUDGET=true`, with limits you are comfortable with.
7. `SCHEDULER_ENABLED` left off until you have watched each workflow run by
   hand at least once.
8. `GET /api/system/security-scan` clean of `critical` and `high` findings.
9. Backups of PostgreSQL. The audit log and the spend ledger are the two
   things you cannot reconstruct.

Deploy the API as any ASGI app (`uvicorn`/`gunicorn -k uvicorn.workers`), and
the frontend with `npm run build && npm start` or as a static-plus-node
deployment on any Next.js host. Set `BACKEND_URL` so the dashboard's `/api/*` rewrite reaches the API when
it does not run on `127.0.0.1:8000`.

**Not exercised in this build:** no deployment was performed, no paid
provider was called, and no external integration was tested against a live
account. Those steps need your credentials.
