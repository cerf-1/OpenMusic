FROM python:3.14-slim

WORKDIR /app

COPY backend/requirements.txt ./backend/requirements.txt

RUN python -m pip install -r backend/requirements.txt

COPY /backend ./backend
COPY /dist ./dist

CMD ["python", "-m", "uvicorn", "--app-dir", "backend", "app:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]