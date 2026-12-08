# Icon contribution function

The Node 22+ `submitEmojis` HTTP function runs in `pvmebackend` / `europe-west1`. It validates public PvME image URLs and opens reviewed catalogue PRs; it never writes directly to master.

## Public submissions

`GET /config` reports availability. `POST /submit` accepts `{ contributor, items }`; each item has `{ name, id, category, id_aliases, image_url }` and optional `preset_type`/`preset_slot`. The response contains the PR `{ url }`.

No sign-in is required. Supplied Discord/GitHub usernames are escaped and marked unverified. CORS restricts browser origins but is not authentication or strong spam prevention. There is no persistent submission state: an uncertain response may follow a successful PR, so inspect the repository before retrying.

Requests allow 1–10 icons and at most 64 KiB. Image URLs must be public `https://img.pvme.io/images/<filename>.png` files, at most 64 KiB, 4,096 pixels per side and 1,048,576 pixels total, with visible and transparent pixels. Redirects, arbitrary URLs, screenshot/PNG payloads and unexpected fields are rejected. Catalogue validation checks metadata and duplicate names/IDs/aliases against the current catalogue, preserving file formatting. Review remains required for concurrent changes.

Contributors upload cleaned PNGs through the existing PvME Discord image bot and submit the public URLs. The function needs no image-store credential.

## Configuration and deployment

Use the existing App with Contents and Pull requests read/write, installed on both staging and production settings repositories. Keep its private key in Secret Manager, bound as `GITHUB_APP_PRIVATE_KEY`, with secretAccessor granted only to the function's dedicated runtime service account. Never put credentials in frontend code or YAML. `preflight.mjs` verifies installation access, permissions and the catalogue without creating refs, commits or PRs.

Copy `config.example.yaml` outside the deployment source. The established routing uses:

```yaml
LIVE_ENABLED: "true"
GITHUB_APP_ID: "4981051"
GITHUB_BASE_BRANCH: "master"
GITHUB_STAGING_REPOSITORY: "rsnx222/pvme-settings"
GITHUB_PRODUCTION_REPOSITORY: "pvme/pvme-settings"
PRODUCTION_ORIGIN: "https://pvme.io"
ALLOWED_ORIGINS: "http://127.0.0.1:8787,http://localhost:8787,https://pvme.io"
```

Localhost requests route to staging; `https://pvme.io` routes to production. Other browser origins are rejected. Keep `LIVE_ENABLED=false` for disabled deployments. Set Pages variable `CONTRIBUTION_ENDPOINT` to the public function base URL; the build injects it into HTML.

For an authorised deployment, substitute the confirmed service-account, local configuration and secret names:

```text
gcloud functions deploy submit-emojis --gen2 --project=pvmebackend --region=europe-west1 --runtime=nodejs22 --source=docs/cloud-functions/emoji-pr --entry-point=submitEmojis --trigger-http --allow-unauthenticated --service-account=emoji-pr@pvmebackend.iam.gserviceaccount.com --memory=256Mi --timeout=300s --max-instances=2 --concurrency=1 --env-vars-file=<local-public-config.yaml> --set-secrets=GITHUB_APP_PRIVATE_KEY=<confirmed-key-secret>:latest
```

## Authenticated bot submissions

The same deployment exposes `GET /bot/catalogue` and `POST /bot/submit` for exact Discord `emoji_id`/`emoji_server` metadata. It preserves the public schema and returns original catalogue JSON without rounding large numeric IDs.

The deployment stays public for the website; IAM does not isolate bot routes. Bot access requires a Google-signed service-account ID token with verified signature, issuer, audience, email and expiry. Origin/CORS never authenticates it. Configure:

- `BOT_ENABLED=true` after review; unset/false disables bot routes
- `BOT_AUDIENCE`: function base URL; `BOT_CALLER_EMAIL`: authorised service account
- `BOT_APPLICATION_ID`, `BOT_COMMAND_GUILD_ID`: expected Discord application/source guild
- `BOT_EMOJI_GUILDS`: JSON object mapping positive server numbers to Discord guild IDs
- `GITHUB_REPOSITORY`: explicit bot target, staging `rsnx222/pvme-settings` or production `pvme/pvme-settings`; browser Origin and payloads cannot select it

Test staging first. The bot must renew short-lived caller tokens and accept only PR URLs from the configured repository. Submissions edit only `emojis/emojis_v2.json` on unique PR branches targeting master, without direct writes or automatic merging. Check for a PR before retrying uncertain failures.

## Local checks

From the repository root:

```sh
npm ci
npm ci --prefix docs/cloud-functions/emoji-pr
npm test
python -m unittest discover -s tests -p 'test_*.py'
```

Python checks require pydantic. Tests mock GitHub and image requests; live preflight and deployment are separate operator actions. `npm run dev` serves the site on port 8787; `npm --prefix docs/cloud-functions/emoji-pr start` starts the function with writes disabled by default. Retain the CommonJS-compatible uuid override and verify Functions Framework startup when updating dependencies.
