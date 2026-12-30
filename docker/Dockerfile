# Karttapullautin in a container (scripts/run-area.sh --tiles-only), e.g. on an Apple Silicon Mac or a PC.
# Build in the root of the repository (docker/start.sh does it): docker build -f docker/Dockerfile .
FROM debian:trixie-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends gdal-bin python3 python3-gdal curl ca-certificates gawk procps \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /pullautin
COPY scripts/ scripts/
RUN scripts/setup.sh --binary-only
COPY index/ index/
COPY docker/run.sh /usr/local/bin/run
ENV PULLAUTIN_TMP=/data PULLAUTIN_RAM=/dev/shm
VOLUME /data /finished
ENTRYPOINT ["run"]
