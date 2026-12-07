# PvME Settings

Centralised JSON settings for PvME guides, guide editor, rotation builder, preset maker and website consumers. Each directory is an independent project with its own dependencies and documentation.

![PvME data flow between Discord bots, shared settings and web applications](.github/images/pvme-settings-overview.png)

## Public data

| Data | Purpose |
| --- | --- |
| [manifest.json](https://raw.githubusercontent.com/pvme/pvme-settings/master/manifest/manifest.json) | Applied Discord structure and publisher mappings |
| [users.json](https://raw.githubusercontent.com/pvme/pvme-settings/settings/users/users.json) | Discord user names and IDs |
| [channels.json](https://raw.githubusercontent.com/pvme/pvme-settings/pvme-discord/channels.json) | Legacy public channel/forum-post names and IDs |
| [roles.json](https://raw.githubusercontent.com/pvme/pvme-settings/pvme-discord/roles.json) | Discord role names and IDs |
| [pvme_spreadsheet.json](https://raw.githubusercontent.com/pvme/pvme-settings/settings/pvme-spreadsheet/pvme_spreadsheet.json) | Displayed PvME spreadsheet data |
| [emojis_v2.json](https://raw.githubusercontent.com/pvme/pvme-settings/master/emojis/emojis_v2.json) | Discord emoji catalogue |

## Components

- [Discord manifest and structural proposals](manifest/README.md)
- [Discord channels and roles](discord_settings/README.md)
- [Discord users](discord_users/README.md)
- [PvME spreadsheet](pvme_spreadsheet/README.md)
- [Emoji catalogue](emojis/README.md)
- [Settings website](docs/README.md)

Each component's README contains its own setup, development, testing and deployment instructions.
