# Scanova — Medical Imaging AI Platform

## Requirements
- **Python 3.12**
- **PostgreSQL 18**

## Setup
1. Install Python packages:
   ```powershell
   pip install -r backend/requirements.txt
   ```
2. Copy `.env.example` to `.env` and set your PostgreSQL `DB_PASSWORD` (and `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` if different).
3. Create a PostgreSQL database named `scanova` and restore `scanova.dump`:
   ```powershell
   pg_restore -U postgres -h localhost -d scanova --clean --if-exists --no-owner --no-privileges scanova.dump
   ```
4. Download the 4 `.pt` diagnostic models and place them inside `backend/models/` (see `backend/models/README.md`).
5. Run `start.bat` (or start `uvicorn main:app --port 8002` in `backend/` and `python dev_server.py` in the root folder), then open `http://localhost:5500`.
