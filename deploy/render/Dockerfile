# The website and the API in one container, for hosts that run a single one, such as Render. Build it from the top folder:
#   docker build -f deploy/render/Dockerfile .

FROM node:22-alpine AS website
WORKDIR /src
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend .
RUN npm run build

FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /srv

RUN apt-get update && apt-get install -y --no-install-recommends nginx-light gettext-base
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/alembic.ini .
COPY backend/alembic alembic
COPY backend/app app
COPY frontend/nginx/default.conf.template frontend/nginx/headers.conf /etc/nginx/kosh/
COPY deploy/render/nginx.conf deploy/render/start.sh deploy/render/up_to_date.py /etc/kosh/
COPY --from=website /src/dist /usr/share/nginx/html

ENV PROMETHEUS_MULTIPROC_DIR=/tmp/kosh-metrics
RUN ln -s /etc/nginx/kosh/headers.conf /etc/nginx/kosh-headers.conf \
    && useradd --uid 1000 app && mkdir -p data/nav_history credentials $PROMETHEUS_MULTIPROC_DIR \
    && chown -R app data $PROMETHEUS_MULTIPROC_DIR
# A free host has little processor time and starts Kosh often, so what can be prepared is prepared here
RUN python -m compileall -q app alembic \
    && python -c "from alembic.config import Config; from alembic.script import ScriptDirectory as S; print(*S.from_config(Config('alembic.ini')).get_heads())" > /etc/kosh/newest-tables
USER app

EXPOSE 10000
CMD ["bash", "/etc/kosh/start.sh"]
