FROM python:3.14-slim AS development

WORKDIR /app

COPY backend/requirements.txt ./backend/requirements.txt

RUN python -m pip install -r backend/requirements.txt

COPY /backend ./backend
COPY /dist ./dist

CMD ["python", "-m", "uvicorn", "--app-dir", "backend", "app:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]

FROM development AS production

RUN apt-get update \
    && apt-get install -y --no-install-recommends bubblewrap \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --uid 10001 --user-group --no-create-home openmusic

USER openmusic

FROM development AS default
