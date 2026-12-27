C = docker compose --env-file .env -f infra/compose.yaml
.PHONY: init up migrate seed lint typecheck test e2e build down
init:
	python3 infra/init.py
up: init
	$(C) up -d --build
migrate: init
	$(C) run --rm migrate
seed: init
	$(C) run --rm migrate python -m shield.seed
lint:
	$(C) run --rm api ruff check .
	$(C) run --rm web npm run lint
typecheck:
	$(C) run --rm web npm run typecheck
test:
	$(C) -p dpdp-shield-test run --rm migrate
	$(C) -p dpdp-shield-test run --rm migrate python -m shield.seed
	$(C) -p dpdp-shield-test run --rm -e SHIELD_INTEGRATION=1 api pytest -q
	$(C) run --rm web npm test
e2e:
	cd apps/web && npm ci && npx playwright install chromium
	cd apps/web && npm run e2e
build: init
	$(C) build
down:
	$(C) down

contracts:
	$(C) exec -T api python -c 'from shield.main import app; import json; print(json.dumps(app.openapi(),indent=2))' > docs/openapi.json
	python3 infra/api_types.py
