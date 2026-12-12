FROM python:3.11-slim

WORKDIR /app/services/ai

RUN pip install --no-cache-dir uv==0.13.12

COPY services/ai/pyproject.toml services/ai/uv.lock services/ai/README.md ./
COPY services/ai/src ./src
COPY packages/shared/src/rulebooks /app/rulebooks

RUN uv sync --frozen --no-dev

ENV COP_RULEBOOK_DIR=/app/rulebooks

EXPOSE 8000

CMD ["uv", "run", "--no-dev", "uvicorn", "cop_ai.api:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000"]
