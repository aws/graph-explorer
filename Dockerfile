# syntax=docker/dockerfile:1
# The Vite+ image supplies the global vp, which installs with the Node.js in
# .node-version and the pnpm in packageManager, and hands vp run to the
# project's installed vite-plus. So the tag can differ from the vite-plus
# catalog version. Pinned by digest.
FROM ghcr.io/voidzero-dev/vite-plus:1.9.0@sha256:31298f327abbf5956873e1be92ae9f3d94847c1f1c8d9232b5cee713f91fd519 AS toolchain
WORKDIR /app

FROM toolchain AS build
# The image has no repository to hook into, so skip the Vite+ commit hooks.
ENV VP_GIT_HOOKS=0
COPY --chown=vp:vp . .
# The node_modules glob matches packages/* in pnpm-workspace.yaml; change both
# together. vp run clean:dep would reinstall before running.
RUN vp install --frozen-lockfile && \
    vp run build && \
    rm -rf node_modules packages/*/node_modules && \
    chmod a+x ./process-environment.sh ./docker-entrypoint.sh && \
    NODE_HOME="$(dirname "$(dirname "$(vp env which node | head -1)")")" && \
    mkdir /tmp/node && \
    cp "$NODE_HOME/bin/node" "$NODE_HOME/LICENSE" /tmp/node/

# Installed from the manifests alone, so the layer is reused until a
# dependency changes and never holds devDependencies. Only the server and its
# workspace dependencies are installed: Vite bundles the client's dependencies
# into dist, so nothing at runtime loads them.
FROM toolchain AS deps
COPY --chown=vp:vp package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc .node-version ./
COPY --chown=vp:vp packages/graph-explorer-proxy-server/package.json packages/graph-explorer-proxy-server/
COPY --chown=vp:vp packages/shared/package.json packages/shared/
RUN vp install --prod --frozen-lockfile --ignore-scripts --filter graph-explorer-proxy-server...

# Pinned by digest to a dated ECR Public snapshot for reproducible builds.
# The tag also pins dnf repo metadata to that date, so a yum update would find
# nothing newer to install.
# openssl generates the self-signed certificate at startup. yum, dnf, and
# python3 come with the base image and are stripped.
FROM public.ecr.aws/amazonlinux/amazonlinux:2023.12.20261204.0@sha256:3e7b0ffe7af430d7af252a12ecb419209afb008e3a3552fab7474ae3e513bbda AS runtime
RUN yum install -y openssl && \
    yum clean all && \
    rpm -qa 'python3*' | while read pkg; do rpm -e --nodeps "$pkg"; done && \
    rpm -qa 'dnf*' 'yum*' 'libdnf*' | while read pkg; do rpm -e --nodeps "$pkg"; done && \
    rm -rf /var/cache/yum /var/cache/dnf
# LICENSE carries the notices for the third-party code built into node.
COPY --from=build --chown=0:0 /tmp/node/node /usr/local/bin/node
COPY --from=build --chown=0:0 /tmp/node/LICENSE /usr/local/LICENSE

ENV HOME=/graph-explorer
# The server listens on 127.0.0.1 unless told otherwise. A published port
# needs it on every interface inside the container. An ENV, unlike an
# entrypoint argument, reaches every way node starts here and images built
# FROM this.
ENV PROXY_SERVER_LISTEN_ADDRESS=::
# Production mode for every way node starts here and images built FROM this.
ENV NODE_ENV=production
WORKDIR /graph-explorer
# Only what the entrypoint and the server read. The server runs its TypeScript
# source directly and loads @graph-explorer/shared from source through the
# workspace symlink, so both keep src and package.json. The pnpm symlinks in
# each node_modules point into the root one.
COPY --from=deps --chown=0:0 /app/node_modules ./node_modules
COPY --from=deps --chown=0:0 /app/packages/graph-explorer-proxy-server/node_modules ./packages/graph-explorer-proxy-server/node_modules
COPY --from=build --chown=0:0 /app/docker-entrypoint.sh /app/process-environment.sh /app/LICENSE /app/NOTICE /app/THIRD_PARTY_LICENSES.txt ./
COPY --from=build --chown=0:0 /app/packages/graph-explorer/.env ./packages/graph-explorer/
COPY --from=build --chown=0:0 /app/packages/graph-explorer/dist ./packages/graph-explorer/dist
COPY --from=build --chown=0:0 /app/packages/graph-explorer-proxy-server/package.json ./packages/graph-explorer-proxy-server/
COPY --from=build --chown=0:0 /app/packages/graph-explorer-proxy-server/cert-info ./packages/graph-explorer-proxy-server/cert-info
COPY --from=build --chown=0:0 /app/packages/graph-explorer-proxy-server/src ./packages/graph-explorer-proxy-server/src
COPY --from=build --chown=0:0 /app/packages/shared/package.json ./packages/shared/
COPY --from=build --chown=0:0 /app/packages/shared/src ./packages/shared/src

EXPOSE 443
EXPOSE 80
EXPOSE 9250
ENTRYPOINT ["node", "/graph-explorer/packages/graph-explorer-proxy-server/src/node-server.ts", "--use-image-defaults"]
