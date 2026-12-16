import { populateServers } from './servers.js';
import { populateCategories } from './categories.js';
import { populateEmojis, refreshEmojiHeaderCount, selectSearchEmoji, tableIcon } from './emojis.js';
import { initContributions } from './contribution/ui.mjs';

let serverCount = 0;

async function populateTables() {
  const configuredManifest = window.__PVME_ASSET_MANIFEST__;
  if (!configuredManifest || configuredManifest === '__PVME_ASSET_MANIFEST_PATH__') {
    throw new Error('This site must be served from its generated Pages build.');
  }
  const manifestPath = configuredManifest;
  const manifestURL = new URL(manifestPath, window.location.href);
  const manifestResponse = await fetch(manifestURL);
  if (!manifestResponse.ok) throw new Error('The deployed asset manifest could not load.');
  const manifest = await manifestResponse.json();
  const catalogueResponse = await fetch(new URL(manifest.catalogue, manifestURL));
  if (!catalogueResponse.ok) throw new Error('The deployed catalogue snapshot could not load.');
  const emojisJSON = await catalogueResponse.json();
  const assets = { recognition: new URL(manifest.recognition, manifestURL).href, catalogueHash: manifest.catalogueHash };

  const emojiServerTableData = getEmojiServerTableData(emojisJSON);

  populateEmojis(emojiServerTableData.emojis);
  populateServers(emojiServerTableData.servers, emojisJSON.categories);
  const categoriesTab = document.getElementById('categories');
  const renderCategories = () => populateCategories(emojisJSON.categories);
  if (categoriesTab.classList.contains('active')) renderCategories();
  else categoriesTab.addEventListener('show.bs.tab', renderCategories, { once: true });
  serverCount = Object.keys(emojiServerTableData.servers).length;
  await initContributions(emojisJSON, assets);
}

function getEmojiServerTableData(emojisJSON) {
  const emojis = [];
  const servers = {};

  for (const server of emojisJSON.servers) {
    servers[server.server] = {
      url: server.url,
      categories: new Set(),
      emojis: []
    };
  }

  for (const category of emojisJSON.categories) {
    for (const emoji of category.emojis) {
      emojis.push({
        ...emoji,
        category: category.name
      });

      if (emoji.emoji_id && emoji.emoji_server in servers) {
        const server = servers[emoji.emoji_server];
        server.emojis.push(tableIcon(emoji));
        server.categories.add(category.name);
      }
    }
  }

  return { emojis, servers };
}

function parseHash() {
  const hash = window.location.hash.replace("#", "");
  const queryParams = new URLSearchParams(window.location.search);

  if (!hash) return { tab: "emojis", query: queryParams.get("q") || "" };

  const [tab, params] = hash.split("?");
  const legacySearchParams = new URLSearchParams(params || "");

  return {
    tab: tab || "emojis",
    query: queryParams.get("q") || legacySearchParams.get("q") || ""
  };
}

function updateHash(tab, query) {
  const url = new URL(window.location.href);
  if (query) url.searchParams.set("q", query);
  else url.searchParams.delete("q");
  url.hash = tab;
  history.replaceState(null, "", url);
}

function updateHeaderCount(tab) {
  if (tab === 'servers') {
    document.getElementById('count-emojis').textContent = `${serverCount} servers`;
  }
}

function restoreStateFromURL() {
  const { tab, query } = parseHash();

  const tabButton = document.getElementById(tab === "contribute" ? "emojis" : tab);
  if (tabButton) {
    const bsTab = new bootstrap.Tab(tabButton);
    bsTab.show();
  }

  if (tab === "contribute") {
    history.replaceState(null, "", "#emojis");
    bootstrap.Modal.getOrCreateInstance(document.getElementById("contribution-modal")).show();
  }

  const searchInput = document.getElementById("search-emojis");

  if (query && searchInput) {
    searchInput.value = query;
    searchInput.dispatchEvent(new Event("input", { bubbles: true }));
  }

  if (tab === "emojis") {
    selectSearchEmoji();
  } else {
    updateHeaderCount(tab);
  }
}

function setupTabListeners() {
  const tabButtons = document.querySelectorAll(".nav-link");

  tabButtons.forEach(btn => {
    btn.addEventListener("click", () => {
      const { query } = parseHash();
      updateHash(btn.id, query);

      if (btn.id === "emojis") {
        selectSearchEmoji();
      } else if (btn.id === "servers") {
        updateHeaderCount(btn.id);
      }
    });

    btn.addEventListener("shown.bs.tab", () => {
      if (btn.id === "emojis") refreshEmojiHeaderCount();
    });
  });
}

function setupSearchListener() {
  const searchInput = document.getElementById("search-emojis");

  if (!searchInput) return;

  searchInput.addEventListener("input", () => {
    const { tab } = parseHash();
    updateHash(tab, searchInput.value);
  });
}

document.addEventListener("DOMContentLoaded", async () => {
  try { await populateTables(); }
  catch { document.getElementById('contribution-status').textContent = 'The catalogue could not load. Refresh the page before preparing contributions.'; }

  setupSearchListener();
  restoreStateFromURL();
  setupTabListeners();
  window.addEventListener('hashchange', restoreStateFromURL);
});
