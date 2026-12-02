ARG ESPLORA_BASE=blockstream/esplora-base@sha256:766f695f00b53ccb25354b95c065ed6dbab39624d6be434caabbaa91b3fb56b8
FROM ${ESPLORA_BASE} AS build

FROM debian:bookworm-slim@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e
COPY contrib/debian.sources /etc/apt/sources.list.d/debian.sources
COPY contrib/debian-inrelease.sha256 /tmp/debian-inrelease.sha256

COPY --from=build /srv/explorer /srv/explorer
COPY --from=build /srv/wally_wasm /srv/wally_wasm
COPY --from=build /root/.nvm /root/.nvm

RUN apt-get -yqq -o APT::Update::Error-Mode=any update \
 && (cd /var/lib/apt/lists && sha256sum --check /tmp/debian-inrelease.sha256) \
 && apt-get -yqq upgrade \
 && apt-get -yqq install nginx libnginx-mod-http-lua tor git curl runit procps socat gpg libatomic1

RUN mkdir -p /srv/explorer/static

COPY ./ /srv/explorer/source

ARG FOOT_HTML

WORKDIR /srv/explorer/source

SHELL ["/bin/bash", "-c"]

# No-op when the base image already has the .nvmrc version; installs it when the base is stale.
RUN source /root/.nvm/nvm.sh \
 && nvm install \
 && npm ci --include=dev \
 && npm test \
 && (cd prerender-server && npm run dist) \
 && DEST=/srv/explorer/static/bitcoin-mainnet \
    npm run dist -- bitcoin-mainnet \
 && DEST=/srv/explorer/static/bitcoin-testnet \
    npm run dist -- bitcoin-testnet \
 && DEST=/srv/explorer/static/bitcoin-testnet4 \
    npm run dist -- bitcoin-testnet4 \
 && DEST=/srv/explorer/static/bitcoin-signet \
    npm run dist -- bitcoin-signet \
 && DEST=/srv/explorer/static/bitcoin-regtest \
    npm run dist -- bitcoin-regtest \
 && DEST=/srv/explorer/static/liquid-mainnet \
    npm run dist -- liquid-mainnet \
 && DEST=/srv/explorer/static/liquid-testnet \
    npm run dist -- liquid-testnet \
 && DEST=/srv/explorer/static/liquid-regtest \
    npm run dist -- liquid-regtest \
 && DEST=/srv/explorer/static/bitcoin-mainnet-blockstream \
    npm run dist -- bitcoin-mainnet blockstream \
 && DEST=/srv/explorer/static/bitcoin-testnet-blockstream \
    npm run dist -- bitcoin-testnet blockstream \
 && DEST=/srv/explorer/static/bitcoin-testnet4-blockstream \
    npm run dist -- bitcoin-testnet4 blockstream \
 && DEST=/srv/explorer/static/bitcoin-signet-blockstream \
    npm run dist -- bitcoin-signet blockstream \
 && DEST=/srv/explorer/static/bitcoin-regtest-blockstream \
    npm run dist -- bitcoin-regtest blockstream \
 && DEST=/srv/explorer/static/liquid-mainnet-blockstream \
    npm run dist -- liquid-mainnet blockstream \
 && DEST=/srv/explorer/static/liquid-testnet-blockstream \
    npm run dist -- liquid-testnet blockstream \
 && DEST=/srv/explorer/static/liquid-regtest-blockstream \
    npm run dist -- liquid-regtest blockstream

# symlink the libwally wasm files into liquid's www directories (for client-side unblinding)
RUN for dir in /srv/explorer/static/liquid*; do ln -s /srv/wally_wasm $dir/libwally; done

# configuration
RUN cp /srv/explorer/source/run.sh /srv/explorer/

# cleanup
RUN apt-get --auto-remove remove -yqq --purge manpages \
 && apt-get clean \
 && apt-get autoclean \
 && rm -rf /usr/share/doc* /usr/share/man /usr/share/postgresql/*/man /var/lib/apt/lists/* /var/cache/* /tmp/* /root/.cache /*.deb /root/.cargo

WORKDIR /srv/explorer
