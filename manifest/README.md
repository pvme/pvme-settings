# Discord manifest

`manifest.json` records PvME Discord structure, ordering and guide mappings. The Manifest Manager publisher maintains verified results; staff use slash commands for routine changes and native Discord administration for renaming, moving and reordering. Cloud Scheduler captures native changes every five minutes; unchanged snapshots do not create commits. Operators can trigger the existing Cloud Scheduler job manually. Other guilds have separate settings.

## Contributor changes

For occasional batches, edit only `manifest/manifest.json` in a normal PR. Wait for successful validation, inspect the operation summary, then **squash merge** with repository write, maintain or admin access. Staff may merge their own PRs without another maintainer's approval. GitHub automatically requests application; the validated staff merge authorises execution without a Discord confirmation.

Supported changes are creation, rename, parent moves, category/channel ordering, guide linking/unlinking and explicit deletion. Existing IDs and types stay stable. Preserve every existing node unless explicitly deleting it. Threads cannot move parents or be manually reordered. Categories and forums cannot map guides. Text, announcement and forum names are lowercased with spaces replaced by hyphens; the validation summary shows the resulting name. Categories and forum post titles preserve spaces.

Place new channels/forums and categories at the desired position under their parent, using stable `new:<name>` IDs until Discord assigns real IDs:

```json
{"id":"new:boss-guide","name":"boss-guide","type":"text","publisherManaged":false}
```

Create forum posts anywhere in their forum's `threads` array with `type:"public_thread"`; Discord controls their display order, and existing posts cannot be manually reordered. New categories have `id`, `name` and `channels`. Use `publisherManaged:true` with exactly one existing guide in `files` to link a supported destination; unlink with `publisherManaged:false` and no `files`:

```json
{"id":"100000000000000001","name":"boss-guide","type":"text","publisherManaged":true,"files":["bosses/boss-guide.txt"]}
```

Deletion requires the complete existing node unchanged, in its existing location, plus `delete:true`. Removing it from JSON is rejected:

```json
{"id":"100000000000000001","name":"boss-guide","type":"text","publisherManaged":false,"delete":true}
```

Deletion destroys the Discord destination and its content. Containers never cascade: each child needs explicit deletion or a separate move first. Limits are **50 operations and five deletions per PR**. The validation summary lists the requested operations.

## Validation and application

Automation checks schema, guide references, operation/deletion limits, explicit intent, manifest-only scope and that the PR is based on verified applied state. The publisher independently verifies merged provenance, successful trusted validation of the exact head before merging, authorised human merging user, immutable merge content, live evidence, permissions and writer ownership.

The merging staff member must check the operation summary, guide/audience choices, destructive intent and permission inheritance. Automated validation cannot establish whether those choices are appropriate. The existing validation check must pass on the final revision; no separate review approval is required. Never bypass failed or missing checks.

Allow one unapplied manifest PR at a time. Wait for reconciliation before updating another structural PR; rerun validation after changes. Master can briefly contain intended changes. Publishing uses its verified applied Git revision until reconciliation writes actual IDs/results back to master. External consumers must read the publisher's verified applied endpoint instead of assuming raw master is already applied.

A failed delivery can be rerun from its existing GitHub Actions run; repeated delivery does not repeat completed operations. Partial failures require the existing publisher status/recovery procedure. Do not revert JSON to undo Discord mutations. See the [publisher recovery instructions](https://github.com/pvme/pvme-bot-guide-publisher#recovery) for operational guidance.

## Permissions

New channels/forums under a category use native Discord category permission inheritance; forum posts inherit their parent forum. Moving existing channels preserves their current permissions. New categories, parentless destinations and explicit `permissionSourceId` templates require a compatible existing source. Unsupported overwrite payloads are rejected, never silently reduced. Manual Discord creation is a valid fallback.

Optional creation hints `permissionSourceId`, `appliedTags` and `messageId` are validated input only. Existing required forum tags must be selected explicitly. Do not request Administrator or broaden bot access to make a template pass. Live permission compatibility is checked by the publisher, not settings CI.

## Validation

From the repository root:

```sh
npm --prefix manifest test
npm --prefix manifest run validate
```

The trusted `Validate manifest intent` PR check also validates desired edits and produces the operation summary. The ordinary validation command checks the applied schema and current guide references; desired temporary IDs/markers are accepted only through PR validation. Shared pure operation/compiler coverage is retained here; live execution, authorisation, concurrency and recovery regression coverage lives in the publisher.
