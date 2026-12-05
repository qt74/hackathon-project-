# AI Company OS
PY := backend/.venv/bin/python
export DATABASE_URL ?= postgresql+psycopg://aios:aios@127.0.0.1:5432/aios

.PHONY: help venv init seed api web test scan status docker
help:
	@grep -E '^[a-z-]+:.*?##' $(MAKEFILE_LIST) | sed 's/:.*##/\t/'

venv:            ## create the backend virtualenv and install deps
	python3 -m venv backend/.venv && backend/.venv/bin/pip install -r backend/requirements.txt

init:            ## create the schema, 53 agents, workflows and the owner
	cd backend && ../$(PY) scripts/manage.py init

seed:            ## load demonstration data (labelled seed_sample)
	cd backend && ../$(PY) scripts/manage.py seed

api:             ## run the API on :8000
	cd backend && ../$(PY) -m uvicorn app.main:app --reload --port 8000

web:             ## run the dashboard on :3000
	cd frontend && npm run dev

test:            ## run the backend test suite
	cd backend && ../$(PY) -m pytest -q

scan:            ## run the security scan
	cd backend && ../$(PY) scripts/manage.py scan

status:          ## health, budget and agent status
	cd backend && ../$(PY) scripts/manage.py status

docker:          ## bring up db + api + web
	docker compose up --build
