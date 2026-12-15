# Dev image for the React client (Vite dev server with /api proxy). Build context: web/.
FROM node:22-alpine
WORKDIR /web
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
EXPOSE 5190
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]
