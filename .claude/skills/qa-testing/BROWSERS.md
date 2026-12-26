# Other Browsers

`launch({ engine: 'firefox' })` and `launch({ engine: 'webkit' })` drive Playwright's own build of each, and
`prepare.mts` checks every one it finds. WebKit is Safari's engine, and every browser's on an iPhone. `throttle`, `heap`
and the blocks `timed` reports are Chromium's alone.

In this build of WebKit a button, a link or a tick box takes the focus when it is pressed. In Safari it takes none, as
`isMouseFocusable` in WebKit's source has it, so whatever waits for a `focusout`, or for the next Tab, can go another
way there. `SAFARI_FOCUS` from the harness has the build do as Safari does:
`launch({ engine: 'webkit', before: SAFARI_FOCUS })`. Try anything that moves the focus with it and without it, and say
in a finding which of the two it takes.

The builds part from what readers have in other ways too:

- WebKit is [built from its main branch](https://playwright.dev/docs/browsers), ahead of any Safari.
- Chromium and Firefox drop changes to the address past 200 in ten seconds, and Playwright lifts that. Give its own
  `launch` `ignoreDefaultArgs: ['--disable-ipc-flooding-protection']` for the one, and the preference
  `dom.navigation.navigationRateLimit.count` at 200 for the other, to have it back. WebKit throws past 100, here too.
- None shows an iPhone's zoom on a focused box under 16 px, nor WebKit's printing, input methods and finger drags.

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
