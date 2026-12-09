# Contributing to Bolna Edge Shield

1. Fork the repository and create a feature branch.
2. Set up the Python virtual environment and install dependencies:
   ```bash
   virtualenv .venv && .venv/bin/pip install -r backend/requirements.txt pytest
   ```
3. Run the backend test suite:
   ```bash
   .venv/bin/pytest -v
   ```
4. Build the frontend to verify TypeScript strictness:
   ```bash
   cd frontend && npm install --legacy-peer-deps && npm run build
   ```
5. Open a pull request with a clear description of your changes.
