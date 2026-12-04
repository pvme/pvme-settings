# channels.json & roles.json

GitHub Actions publishes both files to the root of `pvme-discord` branch every hour.

Includes public channels and forum posts (there's some excluded like #pvm-help-forums).

## Local development

Requires Node 22+ + `DISCORD_TOKEN` in `.env`

```sh
node --env-file=.env discord_settings/export.mjs
node --test discord_settings/export.test.mjs
```

Outputs to: `.local-references/discord-settings/`
