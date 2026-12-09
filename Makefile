.PHONY: up test bench build-frontend

up:
	PYTHONPATH=backend .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload

test:
	.venv/bin/pytest -v

bench:
	.venv/bin/python bench/run_bench.py --url http://127.0.0.1:8000 --requests 500 --concurrency 25

build-frontend:
	cd frontend && npm run build
