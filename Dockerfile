FROM nginx:1.31.11-alpine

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

CMD ["nginx", "-g", "daemon off;"]
