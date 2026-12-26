FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PORT=8000 \
    CACHE_DIR=/tmp/assigna-cache \
    ORTOOLS_WORKERS=1 \
    DISABLE_DOCS=1

WORKDIR /app

# Install Python dependencies first so Docker layer caching speeds up redeploys
COPY requirements.txt .
RUN pip install --upgrade pip \
    && pip install -r requirements.txt

# Copy backend source
COPY app ./app
COPY run.py .

# Run as a non-root user with a writable cache directory
RUN useradd --create-home --shell /bin/bash appuser \
    && mkdir -p /tmp/assigna-cache \
    && chown -R appuser:appuser /app /tmp/assigna-cache

USER appuser

EXPOSE 8000

CMD ["python", "run.py"]
