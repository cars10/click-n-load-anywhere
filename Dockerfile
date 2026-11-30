# Dev/build environment: node plus Chromium (allows --load-extension) for the e2e test.
FROM node:26-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends chromium openssl \
 && rm -rf /var/lib/apt/lists/*
ENV CHROME=/usr/bin/chromium HOME=/tmp
WORKDIR /app
