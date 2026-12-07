# Discord manifest

`manifest.json` records PvME Discord structure, real Discord IDs and guide mappings for guild `534508796639182860`. The publisher manages applied changes; contributors propose desired changes separately. Schema v1 and the compact JSON format remain unchanged. `publisherManaged` and `files` identify destinations linked to guides.

## Contributor proposals

Add a new `manifest/proposals/<id>.json` file. Do not edit the applied manifest or modify/delete an existing pending proposal. Proposal IDs must match their filenames; operation IDs must be unique within a proposal, with at most 50 operations. Replace example placeholders with real IDs from the applied manifest and existing paths from `pvme/pvme-guides/master`.

```json
{
  "version": 1,
  "guildId": "534508796639182860",
  "id": "rename-guide",
  "operations": [
    {
      "id": "rename",
      "action": "update",
      "channelId": "CHANNEL_ID",
      "expected": { "name": "old-name", "type": "text", "parentId": "CATEGORY_ID", "file": "path/guide.txt" },
      "name": "new-name"
    }
  ]
}
```

Existing-target operations require all four `expected` fields: `name`, `type`, `parentId` and `file`. Use JSON `null` for no parent or no guide mapping. Starting values must match the applied manifest; omitted update fields remain unchanged.

| Action | Supported changes |
| --- | --- |
| `create` | Category, text/announcement channel, forum or maintained public/private/announcement thread |
| `update` | Rename, move a channel between categories or change its optional guide mapping |
| `mapping` | Link/remap a guide, or unlink with `file: null`, while retaining messages |
| `order` | Reorder the complete existing sibling set of categories or channels |
| `delete` | Delete a destination and all its content, with explicit `confirm: true` |

Creation examples for the `operations` array:

```json
[
  { "id": "new-guide", "action": "create", "type": "text", "name": "new-guide", "parentId": "CATEGORY_ID", "file": "path/guide.txt" },
  { "id": "new-category", "action": "create", "type": "category", "name": "Guides", "permissionSourceId": "CATEGORY_TEMPLATE_ID" },
  { "id": "new-forum", "action": "create", "type": "forum", "name": "new-forum", "parentRequest": "new-category" },
  { "id": "new-post", "action": "create", "type": "public_thread", "name": "New guide", "parentRequest": "new-forum" }
]
```

Use `parentId` for an existing parent or `parentRequest` for another creation in the same proposal. `file` is optional for publishing destinations; categories/forums cannot have guide mappings. Existing forums requiring tags need `appliedTags: ["EXISTING_TAG_ID"]`; tags are not copied, created or migrated. Private threads require a text parent; announcement threads require an announcement parent and existing starter `messageId`. Threads cannot move parents or be manually reordered; channel types cannot change.

Other operation examples, using matching starting values:

```json
[
  { "id": "move", "action": "update", "channelId": "CHANNEL_ID", "expected": { "name": "guide", "type": "text", "parentId": "OLD_CATEGORY_ID", "file": null }, "parentId": "NEW_CATEGORY_ID" },
  { "id": "unlink", "action": "mapping", "channelId": "CHANNEL_ID", "expected": { "name": "guide", "type": "text", "parentId": "CATEGORY_ID", "file": "path/guide.txt" }, "file": null },
  { "id": "order", "action": "order", "parentId": "CATEGORY_ID", "expected": ["FIRST_ID", "SECOND_ID"], "ids": ["SECOND_ID", "FIRST_ID"] },
  { "id": "delete", "action": "delete", "channelId": "CHANNEL_ID", "expected": { "name": "guide", "type": "text", "parentId": "CATEGORY_ID", "file": null }, "confirm": true }
]
```

For ordering, `parentId` is a category ID, `null` for uncategorised channels or `"categories"` for categories; the expected and desired lists must contain the same complete sibling set, respecting Discord's text/voice grouping. Remove or move children explicitly before deleting a container; deletion is not tracked-guide cleanup and may remove unrelated content.

## Review and confirmation

1. Open a PR containing a new proposal file and explain the intended change
2. Check validation and obtain maintainer approval; reviewers must verify starting values, guide paths, access policy and destructive consequences
3. After merge, Editing Staff use `/structure pending`, then `/structure preview proposal:<id>` in PvME Discord
4. Read the current plan and confirm it explicitly; merging alone never changes Discord or activates the proposal

Automated validation checks proposal structure, references and guide paths, and rejects contributor edits to applied configuration or existing proposals. Reviewers must refuse failed or missing checks and inspect rename/removal diffs; automated validation is not a substitute for review. Stale starting values or overlapping changes require a revised proposal rather than silently overwriting current state.

## Permissions

New channels/forums inherit their category permissions when `permissionSourceId` is omitted. Forum posts inherit their parent forum and must not specify a template. Existing channel moves preserve their current permission overwrites rather than synchronising to the destination category.

New categories, parentless channels and explicit custom templates require an existing compatible source; category/forum templates must be the same kind. The publisher checks every allow/deny bit against its live permissions before creation. Incompatible templates are rejected without dropping permissions or falling back to inheritance; do not grant Administrator as a workaround. Manual Discord creation with the intended access policy remains a valid operator fallback.

Settings validation cannot check live Discord permissions. Reviewers must confirm the chosen category/template preserves the intended audience and staff access. Activation, manual creation/inventory, recovery and deployment instructions belong in the publisher [management runbook](https://github.com/pvme/pvme-bot-guide-publisher/blob/master/docs/manifest-management.md) and [operations documentation](https://github.com/pvme/pvme-bot-guide-publisher/blob/master/docs/operations.md).

## Validation and tests

Requires Node.js 22.12 or newer, with no dependencies to install. From the repository root:

```sh
npm test --prefix manifest
npm run validate --prefix manifest
```

Tests run offline. Validation checks the applied manifest against current guide paths on GitHub; optional `GITHUB_TOKEN` authentication helps avoid unauthenticated API limits. PR validation also checks pending proposals against the applied configuration.
