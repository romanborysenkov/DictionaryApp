# Build context: repository root (needs server/ and db/migrations).
FROM debian:bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends \
        build-essential cmake ninja-build git ca-certificates pkg-config libpq-dev libasio-dev libsodium-dev libcurl4-openssl-dev libssl-dev \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY server/ server/
# Crow translation units are memory-hungry; keep parallelism low for small Docker VMs.
ARG BUILD_JOBS=2
RUN cmake -S server -B build -G Ninja -DCMAKE_BUILD_TYPE=Release && cmake --build build --parallel ${BUILD_JOBS}

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends libpq5 libsodium23 libcurl4 libssl3 ca-certificates curl \
    && rm -rf /var/lib/apt/lists/* && useradd --system --home /app dict
WORKDIR /app
COPY --from=build /src/build/dict_server /app/dict_server
COPY db/migrations /app/db/migrations
RUN mkdir -p /data/storage && chown -R dict /data
USER dict
EXPOSE 8090
HEALTHCHECK --interval=10s --timeout=3s CMD curl -fsS http://localhost:8090/api/v1/health || exit 1
CMD ["/app/dict_server"]
