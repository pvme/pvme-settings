# PvME icon catalogue

The [live catalogue](https://pvme.io/pvme-settings/) browses `emojis_v2.json`, filters by name/category, identifies Discord emoji servers and copies guide-ready icon strings.

## Local development

Use the repository development server so generated catalogue and recognition assets are available:

```powershell
npm ci
Copy-Item .env.example .env
npm ci --prefix docs/cloud-functions/emoji-pr
npm test
npm run dev
```

Open `http://127.0.0.1:8787`. The ignored `.env` contains the public staging endpoint, never credentials. Local submissions target `rsnx222/pvme-settings`. Tests mock external writes.

`npm run build:site` writes ignored `dist/` output with matching content-hashed catalogue/recognition assets. `npm run dev` rebuilds before serving. The Pages workflow builds on catalogue/generator changes; dispatch it manually to refresh image-host artwork. Serving unbuilt source cannot provide the generated assets.

## Contributions

The **Add icons** modal detects and cleans icons from a pasted/uploaded PNG, lets contributors describe them, then submits a reviewed PR. No login is required; supplied usernames are marked unverified. Contributors download prepared PNGs, upload them through the existing PvME Discord bot and paste the resulting `img.pvme.io` URLs. See [function configuration and limitations](cloud-functions/emoji-pr/README.md).

Use original, unscaled screenshots at 100% interface scale with supported opaque slot backgrounds and intact 38×34 borders. Arbitrary styles/scales and worn-equipment cleanup are unsupported. Extraction supports 28 icons at a time, with 10 per PR. Missing artwork and visually identical matches need manual comparison. The browser rejects mismatched catalogue/recognition assets; individual thumbnails can fail independently.

Extraction/matching assets are adapted from [preset-maker PR 238](https://github.com/pvme/preset-maker/pull/238), authored by RSSaltea and adjusted by x222. Keep the [original screenshot fixtures](../tests/fixtures/README.md) and their geometry/pixel-preservation regressions when changing recognition.
