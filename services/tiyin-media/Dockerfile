FROM node:24-bookworm-slim
WORKDIR /opt/tiyin
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && ffmpeg -hide_banner -encoders 2>/dev/null | grep -q libx264 \
    && ffmpeg -hide_banner -encoders 2>/dev/null | grep -q libwebp \
    && ffmpeg -hide_banner -encoders 2>/dev/null | grep -q ' aac ' \
    && ffprobe -version >/dev/null
COPY services/tiyin-media/package*.json ./
RUN --mount=type=secret,id=npm_ca \
    if [ -f /run/secrets/npm_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; fi \
    && npm ci --omit=dev && npm cache clean --force
COPY lib/storefrontVariants.cjs lib/storefrontVariants.cjs
COPY services/tiyin-media/worker.cjs services/tiyin-media/worker.cjs
ENV NODE_ENV=production TMPDIR=/tmp MALLOC_ARENA_MAX=2 UV_THREADPOOL_SIZE=1
USER node
CMD ["node", "services/tiyin-media/worker.cjs"]
