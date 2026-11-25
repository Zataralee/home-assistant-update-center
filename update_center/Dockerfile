FROM node:24-bookworm-slim
WORKDIR /opt/update-center
COPY package.json server.mjs supervisor.mjs queue.mjs demo.mjs support.mjs ./
COPY web ./web
ENV NODE_ENV=production
ENV UPDATE_CENTER_DATA=/data
EXPOSE 8099
CMD ["node", "server.mjs"]
