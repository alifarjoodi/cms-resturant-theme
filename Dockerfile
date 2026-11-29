FROM node:22-alpine
WORKDIR /app
COPY --chown=node:node server.mjs menu.mjs index.html styles.css style.css ./
COPY --chown=node:node images ./images
USER node
EXPOSE 3000
CMD ["node", "server.mjs"]
