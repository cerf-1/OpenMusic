FROM mariadb:11.4.14@sha256:221c31c85c2243416cd7067326bc803694243bcf1d1edd3e655bee3e3124a476

# Preserve the pinned MariaDB build while applying compatible Ubuntu security updates.
RUN rm -f /etc/apt/sources.list.d/mariadb.list \
    && apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get -y upgrade \
    && rm -rf /var/lib/apt/lists/* \
    && test "$(dpkg-query -W -f='${Version}' mariadb-server)" = '1:11.4.14+maria~ubu2404' \
    && rm /usr/local/bin/gosu

# The upstream entrypoint and healthcheck use only gosu USER COMMAND.
COPY --chmod=0755 mariadb-switch-user /usr/local/bin/gosu
RUN sed -i 's/\r$//' /usr/local/bin/gosu

# The MariaDB entrypoint executes this script on a fresh volume.
COPY --chmod=0755 db-roles.sh /docker-entrypoint-initdb.d/10-openmusic-roles.sh
RUN sed -i 's/\r$//' /docker-entrypoint-initdb.d/10-openmusic-roles.sh
