# --- build stage -------------------------------------------------------------
FROM node:20-alpine AS build
WORKDIR /app

# PKCE is a public-client flow: the client ID is not a secret, but it is baked
# into the JS bundle at build time, so pass it as a build ARG.
ARG VITE_SPOTIFY_CLIENT_ID
ENV VITE_SPOTIFY_CLIENT_ID=$VITE_SPOTIFY_CLIENT_ID

COPY package.json package-lock.json ./
RUN npm ci --silent
COPY . .
RUN npm run build

# --- runtime stage -----------------------------------------------------------
FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1/ >/dev/null || exit 1
