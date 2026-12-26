# Other Browsers

`launch({ engine: 'firefox' })` and `launch({ engine: 'webkit' })` drive Playwright's own build of each, and
`prepare.mts` checks every one it finds. WebKit is Safari's engine, and every browser's on an iPhone. `throttle`, `heap`
and the blocks `timed` reports are Chromium's alone.

A machine with an open network fetches both with one command:

```bash
pnpm exec playwright install firefox webkit
```

A Claude Code cloud session's network refuses that download and lets in the image Microsoft publishes the same builds
in, whose last two layers are Firefox and WebKit:

```bash
(
  IMAGE=https://mcr.microsoft.com/v2/playwright
  VERSION=$(pnpm exec playwright --version | cut -d' ' -f2)
  mkdir -p .cache/browsers && cd .cache/browsers

  curl -sS -H 'Accept: application/vnd.oci.image.manifest.v1+json' "$IMAGE/manifests/v$VERSION-noble-amd64" |
    jq -r '.layers[-2:][].digest | ltrimstr("sha256:") | "\(.)  \(.)"' >layers

  for layer in $(cut -d' ' -f1 layers); do curl -sSL "$IMAGE/blobs/sha256:$layer" -o "$layer"; done

  sha256sum -c layers && for layer in $(cut -d' ' -f1 layers); do
    tar -xzf "$layer" -C "$PLAYWRIGHT_BROWSERS_PATH" --strip-components=1 --wildcards 'ms-playwright/*-*'
  done
)
pnpm exec playwright install-deps firefox webkit
```
