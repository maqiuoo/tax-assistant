FROM node:24-bookworm-slim AS web
WORKDIR /project/apps/web
COPY apps/web/package*.json ./
RUN npm ci --no-audit --no-fund
COPY apps/web/ ./
ARG VITE_PUBLIC_CONTACT
RUN npm run build

FROM python:3.12-slim-bookworm
WORKDIR /project
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY data data
COPY services/api/app services/api/app
COPY --from=web /project/apps/web/dist apps/web/dist
USER 10001
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD ["python", "-c", "from urllib.request import urlopen; urlopen('http://127.0.0.1:8080/index.html', timeout=3).close()"]
CMD ["python","-m","uvicorn","services.api.app.main:app","--host","0.0.0.0","--port","8080","--no-access-log"]
