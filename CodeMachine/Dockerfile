FROM node:22-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    git \
    python3 \
    python3-pip \
    python3-venv \
    build-essential \
    ca-certificates \
    curl \
    ripgrep \
    jq \
    fd-find \
    unzip \
    zip \
  && rm -rf /var/lib/apt/lists/* \
  && ln -s /usr/bin/fdfind /usr/local/bin/fd

WORKDIR /workspace

COPY docker/entrypoint.sh /usr/local/bin/codemachine-entrypoint
RUN chmod +x /usr/local/bin/codemachine-entrypoint

ENTRYPOINT ["/usr/local/bin/codemachine-entrypoint"]
