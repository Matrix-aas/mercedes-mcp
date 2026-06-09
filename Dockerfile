# mercedes-mcp — Streamable HTTP server image.
# Self-contained: bakes the committed corpus embeddings (.cache/emb-*.json), the
# downloaded e5-small weights (.models/) and the CBF corpus (cbf/), so the server
# needs no network and no build-index at runtime. onnxruntime-node ships glibc
# prebuilts, so we use the Debian-based bun image (NOT alpine/musl).
FROM oven/bun:1

WORKDIR /app

# node_modules is excluded via .dockerignore so the install is clean and arch-correct
# for linux (the host's onnxruntime-node binary would be the wrong platform).
COPY . .
RUN bun install --frozen-lockfile

# transformers embedder needs the model weights (baked in .models) to embed live queries.
ENV MERCEDES_MCP_EMBEDDER=transformers \
    NODE_ENV=production

EXPOSE 8765

# Liveness via the built-in GET /health (bun fetch — no curl needed in the image).
# start-period covers the one-time model load (~a few seconds on first request init).
HEALTHCHECK --interval=20s --timeout=5s --start-period=45s --retries=5 \
  CMD bun -e "fetch('http://127.0.0.1:8765/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Bind 0.0.0.0 so Traefik can reach it over the docker network (the new --host flag).
CMD ["bun","run","mercedes-mcp","serve","--http","--host","0.0.0.0","--port","8765"]
