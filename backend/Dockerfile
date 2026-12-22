FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /srv

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY alembic.ini .
COPY alembic alembic
COPY app app

RUN useradd --uid 1000 app && mkdir -p data/nav_history credentials && chown -R app data
USER app

EXPOSE 8000
HEALTHCHECK --interval=10s --timeout=3s --start-period=60s --retries=5 \
    CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=2)"]

# Check the database can be reached, then update the tables. Upgrades only add to the database, they never remove data.
CMD ["sh", "-c", "python -m app.db.check && alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port 8000"]
