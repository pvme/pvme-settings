# Discord manifest

| File | Purpose |
| --- | --- |
| `manifest.json` | Discord structure and publishing mappings. |
| `manifest.js` | Load, validate and look up manifest entries. |
| `refresh.js` | Fetch Discord structure and write a refresh candidate. |
| `automation.js` | Create or update the refresh PR in GitHub Actions. |

Requires Node.js >=22.12 with no dependencies to install. Run these commands from `manifest/`:

```sh
npm test                              # Offline regression tests
npm run validate                      # Validate schema and current guide paths
npm run refresh                       # Write manifest.next.json from Discord
npm run validate -- manifest.next.json
git diff --no-index -- manifest.json manifest.next.json
```

The diff command exits with code 1 when files differ. Once you've reviewed the candidate, copy it over `manifest.json` and check the normal Git diff. Local refresh never commits or pushes.

Set `DISCORD_TOKEN` in your environment or an ignored `manifest/.env`. Refresh also checks the sibling `pvme-bot-guide-publisher/.env`; set `PUBLISHER_ROOT` to use a different directory. To exclude confirmed temporary channels, set `MANIFEST_EXCLUDED_CHANNEL_IDS` to a JSON array of IDs or put the array in the ignored `data/excluded-channels.json` file.

Guide-path validation uses `GITHUB_TOKEN` when available; the workflow supplies its existing token to both validation steps. Local validation also works without a token, subject to GitHub's unauthenticated API limit. GitHub API failures include the returned error message.

`manifest.json` contains categories, channels and maintained threads. Each channel's `publisherManaged` flag records publisher ownership, and `files` lists its guide paths. `manifest.js` handles loading, validation and lookups. `refresh.js` fetches the Discord structure and formats the result.

Refresh covers the structure visible to the publisher bot. It preserves mappings, ownership and compact formatting, ignores community threads and member-counter renames, and stops if requests fail or known channels are missing. It doesn't access Firestore or write to Discord.

## GitHub refresh

The workflow runs hourly at minute 17. You can also run it from **Actions → Refresh Discord manifest → Run workflow**. `automation.js` creates or updates a single PR on `automation/manifest-refresh` when the structure changes. If nothing changes, it creates no commit or PR.

Refresh runs are serialized and stop if the default branch changes during a run. Manual commits on the automation branch are protected. Make publishing mapping changes through ordinary PRs.

The workflow needs the publisher bot's token in the `DISCORD_TOKEN` Actions secret and permission to create pull requests. It uses GitHub's built-in `GITHUB_TOKEN`, so there is no separate GitHub credential to configure. Temporary channel exclusions can be supplied through the `MANIFEST_EXCLUDED_CHANNEL_IDS` repository variable.

Before merging a refresh PR, check that **Manifest validation** has passed against the latest default branch. If GitHub asks for approval to run the checks, select **Approve workflows to run**.

No new bot permissions or dispatch token are needed. Gateway events are disabled because the production Cloud Run service throttles CPU between requests and cannot reliably maintain background Gateway heartbeats. Scheduled and manual refreshes run separately from guide publishing.
