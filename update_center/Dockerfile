FROM node:24-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530
ARG BUILD_VERSION
LABEL io.hass.type="addon" \
      io.hass.version="${BUILD_VERSION}" \
      org.opencontainers.image.version="${BUILD_VERSION}" \
      org.opencontainers.image.source="https://github.com/Zataralee/home-assistant-update-center"
WORKDIR /opt/update-center
COPY package.json server.mjs supervisor.mjs queue.mjs demo.mjs support.mjs timing.mjs ./
COPY web ./web
ENV NODE_ENV=production
ENV UPDATE_CENTER_DATA=/data
EXPOSE 8099
ENTRYPOINT ["/usr/local/bin/node"]
CMD ["server.mjs"]
