# Updating users.json

[users.json](https://raw.githubusercontent.com/pvme/pvme-settings/settings/users/users.json) records Discord usernames and IDs referenced in guides. Updates run manually with a local bot token; keep that token in an ignored `.env` file.

From `discord_users`, configure:

```toml
# .env
BOT_TOKEN = "<BOT_TOKEN>"
```

Run `update_users.bat` from this directory. It clones the guides, installs `requirements.txt`, generates `users.json`, then commits and pushes the result to `settings/users`; review the script and authorise those writes before running it. It also replaces its local `pvme-guides` and `pvme-settings` checkout folders.

For dependency maintenance, create a Python virtual environment, install `pip-tools` and update `requirements.txt` from `requirements.in` using the [pip-tools workflow](https://pip-tools.readthedocs.io/en/latest/).
