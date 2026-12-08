# PvME Settings

Centralised PvME settings for data like our Discord channels mapping to guide files, emoji catalogue and spreadsheet info and more.

![PvME data flow between Discord bots, shared settings and web applications](.github/images/pvme-settings-overview.png)
([Download](.github/images/pvme-settings-overview.drawio) and edit this diagram at [Diagrams.net](https://app.diagrams.net/))

## Sub-directories

Each directory is an independent project with its own dependencies and documentation for development.

| Data | Purpose | Development Guide |
| --- | --- | --- |
| [manifest.json](https://raw.githubusercontent.com/pvme/pvme-settings/master/manifest/manifest.json) | Discord structure and guide mapping intent; applied state is served by the publisher | [Manifest](manifest/README.md) |
| [users.json](https://raw.githubusercontent.com/pvme/pvme-settings/settings/users/users.json) | Discord user names and IDs | [Users](discord_users/README.md) |
| [channels.json](https://raw.githubusercontent.com/pvme/pvme-settings/pvme-discord/channels.json) | Legacy public channel/forum-post names and IDs | [Channels](discord_settings/README.md) |
| [roles.json](https://raw.githubusercontent.com/pvme/pvme-settings/pvme-discord/roles.json) | Discord role names and IDs | [Roles](discord_settings/README.md) |
| [pvme_spreadsheet.json](https://raw.githubusercontent.com/pvme/pvme-settings/settings/pvme-spreadsheet/pvme_spreadsheet.json) | Displayed PvME spreadsheet data | [PvME spreadsheet](pvme_spreadsheet/README.md) |
| [emojis_v2.json](https://raw.githubusercontent.com/pvme/pvme-settings/master/emojis/emojis_v2.json) | Discord emoji catalogue | [Emoji catalogue](emojis/README.md) / [Emoji website](docs/README.md) |
