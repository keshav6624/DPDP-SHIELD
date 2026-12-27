FROM ghcr.io/astral-sh/uv:0.7.13 AS uv
FROM python:3.12-slim
COPY --from=uv /uv /usr/local/bin/uv
WORKDIR /app
COPY requirements.lock ./
RUN uv venv --python /usr/local/bin/python .venv && uv pip sync --python .venv/bin/python --strict requirements.lock
COPY . .
ENV PATH="/app/.venv/bin:$PATH" PYTHONUNBUFFERED=1
CMD ["uvicorn","shield.main:app","--host","0.0.0.0","--port","8000","--no-access-log","--no-proxy-headers"]
