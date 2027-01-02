FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginxinc/nginx-unprivileged:stable-alpine
# Where the server listens, where the backend is, and which server in front may tell the visitor's address, in which header
ENV PORT=5173 BACKEND_URL=http://backend:8000 TRUSTED_PROXY=127.0.0.1 VISITOR_HEADER=X-Forwarded-For
ENV NGINX_ENVSUBST_FILTER="^(PORT|BACKEND_URL|TRUSTED_PROXY|VISITOR_HEADER)$"
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY nginx/headers.conf /etc/nginx/kosh-headers.conf
COPY --from=build /src/dist /usr/share/nginx/html
EXPOSE 5173
HEALTHCHECK --interval=10s --timeout=3s --retries=5 CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:5173/"]
