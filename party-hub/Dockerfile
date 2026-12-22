FROM nginx:alpine

# Custom Nginx reverse proxy configuration
COPY nginx.conf /etc/nginx/nginx.conf
COPY nginx-locations.conf /etc/nginx/treffen-locations.conf
COPY nginx-proxy.conf /etc/nginx/treffen-proxy.conf
COPY nginx-ssl.conf /etc/nginx/treffen-ssl.conf.template
COPY 40-enable-ssl.sh /docker-entrypoint.d/40-enable-ssl.sh
COPY 15-treffen-resolver.sh /docker-entrypoint.d/15-treffen-resolver.sh
COPY 16-treffen-workers.sh /docker-entrypoint.d/16-treffen-workers.sh
# Vorgabe, falls nginx ohne Entrypoint startet (wird beim Containerstart überschrieben)
RUN chmod +x /docker-entrypoint.d/40-enable-ssl.sh /docker-entrypoint.d/15-treffen-resolver.sh /docker-entrypoint.d/16-treffen-workers.sh \
    && /docker-entrypoint.d/16-treffen-workers.sh \
    && mkdir -p /etc/nginx/ssl-enabled \
    && echo 'resolver 127.0.0.11 valid=10s ipv6=off;' > /etc/nginx/treffen-resolver.conf

# Copy static web assets into Nginx webroot (ohne Tests, Dockerfiles, Nginx-Konfigs oder Skripte)
COPY . /usr/share/nginx/html
RUN rm -rf /usr/share/nginx/html/tests \
    /usr/share/nginx/html/Dockerfile \
    /usr/share/nginx/html/*.conf \
    /usr/share/nginx/html/*.sh

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
