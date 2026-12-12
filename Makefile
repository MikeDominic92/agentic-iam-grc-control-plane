# AegisJIT reviewer contract. `make verify` is the single local gate.
PYTHON ?= python
NPM ?= npm
PG_IMAGE ?= pgvector/pgvector:pg16
PG_PORT ?= 55432
PG_URL ?= postgresql://app:app@127.0.0.1:$(PG_PORT)/aegisjit

.PHONY: verify verify-pg test evals claims claims-check confidentiality frontend e2e slop diagram

verify: test evals confidentiality claims-check frontend

test:
	$(PYTHON) -m pytest -q

evals:
	$(PYTHON) evals/run_eval.py

claims:
	$(PYTHON) scripts/sync_claims.py

claims-check:
	$(PYTHON) scripts/sync_claims.py --check

confidentiality:
	$(PYTHON) scripts/check_confidentiality.py

frontend:
	$(NPM) --prefix frontend ci
	$(NPM) --prefix frontend run typecheck
	$(NPM) --prefix frontend run test:unit
	$(NPM) --prefix frontend run build

e2e:
	$(NPM) --prefix frontend run test:e2e

slop:
	$(PYTHON) scripts/slop_gate.py

diagram:
	$(PYTHON) scripts/generate_svg_diagram.py
	node scripts/render_arch_png.mjs

# PostgreSQL 16 parity: start a throwaway container on $(PG_PORT), seed it, run pytest, then stop it.
verify-pg:
	docker run -d --rm --name aegisjit-verify-pg -p $(PG_PORT):5432 \
		-e POSTGRES_USER=app -e POSTGRES_PASSWORD=app -e POSTGRES_DB=aegisjit $(PG_IMAGE)
	@for i in $$(seq 1 30); do \
		docker exec aegisjit-verify-pg pg_isready -U app -d aegisjit >/dev/null 2>&1 && break; sleep 1; \
	done
	DATABASE_URL=$(PG_URL) $(PYTHON) scripts/seed_synthetic.py && \
		DATABASE_URL=$(PG_URL) $(PYTHON) -m pytest -q; \
		status=$$?; docker stop aegisjit-verify-pg >/dev/null; exit $$status
