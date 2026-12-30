# Two images, built in the root of the repository:
#   docker build --target tiles ...   Karttapullautin only: tiles of blocks for another computer (docker/start.sh)
#   docker build --target all ...     everything from the laser scanning to a map in the browser (docker/all-in-one.sh)
FROM debian:trixie-slim AS tiles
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

FROM tiles AS all
RUN apt-get update \
    && apt-get install -y --no-install-recommends openjdk-25-jdk-headless caddy libarchive-tools tzdata \
    && rm -rf /var/lib/apt/lists/*
ARG JBANG_VERSION=0.145.0
RUN curl -fsSL "https://github.com/jbangdev/jbang/releases/download/v$JBANG_VERSION/jbang-$JBANG_VERSION.tar" | tar -x -C /opt \
    && ln -s "/opt/jbang-$JBANG_VERSION/bin/jbang" /usr/local/bin/jbang
COPY planetiler/ planetiler/
# the libraries into the image
RUN for f in planetiler/*.java; do jbang build "$f" || exit 1; done
COPY Caddyfile ./
COPY viewer/ viewer/
COPY docker/everything.sh /usr/local/bin/everything
ENV MTK_GPKG=/data/mtkmaasto.gpkg
EXPOSE 8090
ENTRYPOINT ["everything"]
