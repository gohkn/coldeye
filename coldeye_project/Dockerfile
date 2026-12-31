# syntax=docker/dockerfile:1.6
# ─────────────────────────────────────────────────────────────────────────────
# Cold Eye Screener — production image
# Multi-stage build keeps the final image lean (~150 MB)
# ─────────────────────────────────────────────────────────────────────────────

# ── Stage 1: builder ────────────────────────────────────────────────────────
FROM python:3.12-slim AS builder

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /build

# System deps required by some yfinance/lxml wheels
RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc \
    && rm -rf /var/lib/apt/lists/*

COPY pyproject.toml README.md ./
COPY coldeye ./coldeye

# Build a wheel and pre-install dependencies into a layer we can copy across
RUN pip install --upgrade pip build && \
    pip wheel --wheel-dir /wheels ".[api]"

# ── Stage 2: runtime ────────────────────────────────────────────────────────
FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    COLDEYE_OUTPUT_DIR=/app/data

# Create a non-root user (security best practice)
RUN groupadd --system coldeye && \
    useradd --system --gid coldeye --create-home --shell /usr/sbin/nologin coldeye

WORKDIR /app

# Install wheels built in the previous stage
COPY --from=builder /wheels /wheels
RUN pip install --no-cache-dir /wheels/*.whl && rm -rf /wheels

# Output directory — mount this as a volume to persist CSVs
RUN mkdir -p /app/data && chown -R coldeye:coldeye /app

USER coldeye

VOLUME ["/app/data"]

# Default command — show help
ENTRYPOINT ["coldeye"]
CMD ["--help"]

LABEL org.opencontainers.image.title="Cold Eye Screener" \
      org.opencontainers.image.description="Bursa Malaysia dividend stock screener based on 冷眼's Five-Star framework" \
      org.opencontainers.image.source="https://github.com/yourname/coldeye-screener" \
      org.opencontainers.image.licenses="MIT"
