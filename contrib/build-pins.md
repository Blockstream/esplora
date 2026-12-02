# Updating the release build

Review image and workflow pin updates weekly. For a Debian refresh, update both bookworm-slim digests together and run `python3 contrib/update-debian-snapshot.py YYYY-MM-DD` with a recent UTC date. Review both snapshot files. The Docker builds check Debian's archive signatures and the committed release-index hashes before installing packages.

Changes to the native base recipe produce a candidate image on GitLab. Its publish jobs run regtest on each native architecture before assembling the multi-architecture index. To promote the base, update the default `ESPLORA_BASE` digest in `contrib/Dockerfile` in a reviewed PR. To test a local base, pass its image name with `--build-arg ESPLORA_BASE=esplora-base:test`. Both the source-built and pinned bases run through regtest on GitHub.

## Publisher settings

A GitLab Maintainer must protect the default branch and the `esplora_v*` tag pattern and restrict who can push them. Mark the Docker Hub write token as a protected, masked CI/CD variable. Scope the publisher variables to the `dockerhub` environment when rolling out this configuration. Branch tests pull public images anonymously.

The GitHub mirror uses the shared publishing workflow's `v1` tag so emergency fixes can reach all repositories that use it. Preserve the caller repository, production environment and release-ref restrictions in the cloud workload identity policy.
