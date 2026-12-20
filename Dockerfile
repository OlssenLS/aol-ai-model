FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HOME=/home/user \
    PATH=/home/user/.local/bin:$PATH \
    PEATFIRE_ROOT=/app \
    PEATFIRE_ARTIFACTS=/app/artifacts/v1 \
    PEATFIRE_WEB_DIR=/app/aol-ai-interface/public \
    PEATFIRE_NOTIFY_DIR=/app/data/notify

RUN apt-get update && apt-get install -y --no-install-recommends \
      libgomp1 \
    && rm -rf /var/lib/apt/lists/*

RUN useradd -m -u 1000 user

WORKDIR /app

# Install CPU-only PyTorch first to avoid ~2 GB of CUDA wheels
COPY requirements-server.txt ./
RUN pip install --no-cache-dir torch==2.15.0 --index-url https://download.pytorch.org/whl/cpu \
 && pip install --no-cache-dir -r requirements-server.txt

COPY --chown=user:user src ./src
COPY --chown=user:user artifacts/v1 ./artifacts/v1
COPY --chown=user:user aol-ai-interface/public ./aol-ai-interface/public
COPY --chown=user:user data/processed/cell_day.parquet ./data/processed/cell_day.parquet
COPY --chown=user:user data/live/features.parquet ./data/live/features.parquet
COPY --chown=user:user data/predictions ./data/predictions
COPY --chown=user:user data/reference ./data/reference

RUN mkdir -p /app/data/notify && chown -R user:user /app/data/notify

USER user

EXPOSE 7860

CMD ["uvicorn", "peatfire.server:app", "--app-dir", "src", "--host", "0.0.0.0", "--port", "7860"]
