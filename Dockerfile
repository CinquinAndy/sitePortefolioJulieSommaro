FROM nginx:1.31.11-alpine

# Security fixes Alpine published after this image was built. Only the packages
# that have one: a full upgrade would also bring in versions released hours ago
RUN apk upgrade --no-cache busybox busybox-binsh ssl_client zlib

# Copy all static files
COPY . /usr/share/nginx/html

# Copy nginx configuration
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Build files have no place in the served folder (.dockerignore keeps the
# others out, nginx.conf has to stay in the build context for the line above)
RUN rm -f /usr/share/nginx/html/nginx.conf \
          /usr/share/nginx/html/Dockerfile \
          /usr/share/nginx/html/docker-compose.yaml \
          /usr/share/nginx/html/docker-compose.yml

EXPOSE 80

# Used by the deployment platform: a new container only replaces the running
# one once this check passes
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=5 \
    CMD wget -q -O /dev/null http://127.0.0.1/api/health || exit 1

CMD ["nginx", "-g", "daemon off;"]
