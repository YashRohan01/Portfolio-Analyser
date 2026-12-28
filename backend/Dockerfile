FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /srv

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY alembic.ini .
COPY alembic alembic
COPY app app

# Where the server processes put their numbers together for /metrics
ENV PROMETHEUS_MULTIPROC_DIR=/tmp/kosh-metrics
RUN useradd --uid 1000 app && mkdir -p data/nav_history credentials $PROMETHEUS_MULTIPROC_DIR \
    && chown -R app data $PROMETHEUS_MULTIPROC_DIR
USER app

EXPOSE 8000
HEALTHCHECK --interval=10s --timeout=3s --start-period=60s --retries=5 \
    CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=2)"]

# Check the database can be reached, then update the tables. Upgrades only add to the database, they never remove data.
# WEB_CONCURRENCY says how many processes there are. Those that stop get 20 seconds to finish what they are doing.
CMD ["sh", "-c", "python -m app.db.check && alembic upgrade head && rm -f $PROMETHEUS_MULTIPROC_DIR/*.db && exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --timeout-graceful-shutdown 20 --no-access-log"]
