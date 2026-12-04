import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

const VIEW_CHANNEL = 1n << 10n;
const PUBLIC_THREADS = new Set([10, 11]);
const THREAD_PARENTS = new Set([0, 5, 15, 16]);
const EXCLUDED_THREAD_PARENTS = new Set([
  "role-submissions",
  "general",
  "rs-general",
  "osrs-general",
  "achievements",
  "pvm-fails",
  "pvm-help",
  "pvm-help-forums",
  "suggestions",
  "bug-reports",
  "vod-reviews",
  "theorycrafting",
  "other-social",
  "plugin-ideas",
  "counting",
  "cmb-achiev-teamforming",
]);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function isPublic(channel, everyone) {
  if (!Array.isArray(channel.permission_overwrites))
    throw new Error(`Missing permission overwrites for ${channel.id}`);
  let permissions = BigInt(everyone.permissions);
  const overwrite = channel.permission_overwrites.find(
    (o) => o.id === everyone.id && Number(o.type) === 0,
  );
  if (overwrite)
    permissions =
      (permissions & ~BigInt(overwrite.deny)) | BigInt(overwrite.allow);
  return (permissions & VIEW_CHANNEL) !== 0n;
}

export function discordClient(
  token,
  { fetchImpl = fetch, sleep = pause } = {},
) {
  if (!token) throw new Error("Set DISCORD_TOKEN (or DISCORD_BOT_TOKEN).");
  return async function get(route) {
    for (let attempt = 0; attempt < 6; attempt++) {
      const response = await fetchImpl(`https://discord.com/api/v10${route}`, {
        headers: {
          Authorization: `Bot ${token}`,
          "User-Agent": "PVME-Settings-Exporter/1.0",
        },
        signal: AbortSignal.timeout(30_000),
      });
      if (response.status === 429) {
        const body = await response.json();
        const seconds = Number(body.retry_after);
        if (!Number.isFinite(seconds) || seconds < 0 || seconds > 300)
          throw new Error("Invalid Discord rate-limit response");
        await sleep(Math.ceil(seconds * 1000) + 100);
        continue;
      }
      if (response.status >= 500 && attempt < 5) {
        await sleep(1000 * 2 ** attempt);
        continue;
      }
      if (!response.ok)
        throw new Error(
          `Discord GET ${route.split("?")[0]} failed (HTTP ${response.status}).`,
        );
      const body = await response.json();
      if (response.headers.get("x-ratelimit-remaining") === "0") {
        const seconds = Number(response.headers.get("x-ratelimit-reset-after"));
        if (Number.isFinite(seconds) && seconds > 0)
          await sleep(Math.ceil(seconds * 1000) + 100);
      }
      return body;
    }
    throw new Error(
      `Discord rate-limit retries exhausted for ${route.split("?")[0]}`,
    );
  };
}

function channelEntry(channel) {
  if (
    !/^\d+$/.test(channel.id) ||
    typeof channel.name !== "string" ||
    !channel.name.length ||
    !Number.isInteger(channel.type)
  ) {
    throw new Error("Invalid channel data; refusing to export.");
  }
  return {
    name: channel.name,
    path: null,
    id: channel.id,
    type: channel.type,
    parent: channel.parent_id ?? null,
  };
}

const byId = (a, b) =>
  BigInt(a.id) < BigInt(b.id) ? -1 : BigInt(a.id) > BigInt(b.id) ? 1 : 0;

export async function generate(get, guildId) {
  if (!/^\d+$/.test(guildId))
    throw new Error("DISCORD_GUILD_ID must be a numeric Discord guild ID.");
  const roles = await get(`/guilds/${guildId}/roles`);
  if (!Array.isArray(roles) || !roles.length)
    throw new Error("Missing guild roles.");
  const everyone = roles.find((r) => r.id === guildId);
  if (!everyone) throw new Error("Missing @everyone role.");
  const guildChannels = await get(`/guilds/${guildId}/channels`);
  if (!Array.isArray(guildChannels) || !guildChannels.length)
    throw new Error("Missing guild channels.");
  const publicChannels = guildChannels.filter((c) => isPublic(c, everyone));
  if (!publicChannels.length)
    throw new Error("No public channels; refusing to export.");
  const parents = new Set(
    publicChannels
      .filter(
        (c) =>
          THREAD_PARENTS.has(c.type) && !EXCLUDED_THREAD_PARENTS.has(c.name),
      )
      .map((c) => c.id),
  );
  const channels = new Map(publicChannels.map((c) => [c.id, channelEntry(c)]));
  function addThreads(threads, expectedParent) {
    if (!Array.isArray(threads)) throw new Error("Invalid thread listing.");
    for (const thread of threads) {
      if (expectedParent && thread.parent_id !== expectedParent)
        throw new Error("Unexpected archived thread parent.");
      if (PUBLIC_THREADS.has(thread.type) && parents.has(thread.parent_id))
        channels.set(thread.id, channelEntry(thread));
    }
  }
  const active = await get(`/guilds/${guildId}/threads/active`);
  addThreads(active.threads);
  for (const parentId of parents) {
    let before;
    const cursors = new Set();
    while (true) {
      const query = new URLSearchParams({ limit: "100" });
      if (before) query.set("before", before);
      const page = await get(
        `/channels/${parentId}/threads/archived/public?${query}`,
      );
      addThreads(page.threads, parentId);
      if (typeof page.has_more !== "boolean")
        throw new Error("Missing archived thread pagination flag.");
      if (!page.has_more) break;
      before = page.threads.at(-1)?.thread_metadata?.archive_timestamp;
      if (
        !before ||
        !Number.isFinite(Date.parse(before)) ||
        cursors.has(before)
      )
        throw new Error("Archived thread pagination did not advance.");
      cursors.add(before);
    }
  }
  const exportedRoles = roles
    .map((r) => {
      if (
        !/^\d+$/.test(r.id) ||
        typeof r.name !== "string" ||
        !Number.isInteger(r.color)
      )
        throw new Error("Invalid role data.");
      return { color: r.color, name: r.name, id: r.id };
    })
    .sort(byId);
  return { channels: [...channels.values()].sort(byId), roles: exportedRoles };
}

async function main() {
  const guildId = process.env.DISCORD_GUILD_ID || "534508796639182860";
  const result = await generate(
    discordClient(process.env.DISCORD_TOKEN || process.env.DISCORD_BOT_TOKEN),
    guildId,
  );
  const output = resolve(
    process.argv[2] || ".local-references/discord-settings",
  );
  await mkdir(output, { recursive: true });
  for (const [name, data] of Object.entries(result))
    await writeFile(
      join(output, `${name}.json`),
      `${JSON.stringify(data, null, 2)}\n`,
    );
  console.log(
    `Exported ${result.roles.length} roles and ${result.channels.length} channels/posts to ${output}`,
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
