const PAGE_SIZE = 100;

const ITEM_TYPE_LABELS = {
  0: 'Inventory', 1: 'Helm', 2: 'Body', 3: 'Legs', 4: 'Main-hand weapon',
  5: 'Off-hand weapon', 6: 'Gloves', 7: 'Boots', 8: 'Aura', 9: 'Ammo',
  10: 'Necklace', 11: 'Ring', 12: 'Cape', 13: 'Pocket',
};

let allEmojis = [];
let matchingEmojis = [];
let renderedCount = 0;
let paginationObserver;
let emojiLayout = new URLSearchParams(window.location.search).get('view') === 'rows' ? 'rows' : 'cards';

export function populateEmojis(emojis) {
  allEmojis = emojis;
  populateFilterOptions();
  applyEmojiFilter();
}

export function selectSearchEmoji() {
  $('#search-emojis').focus();
}

export function refreshEmojiHeaderCount() {
  updateEmojiListStatus();
}

function emojiRow(emoji) {
  const aliasesText = emoji.id_aliases?.length ? emoji.id_aliases.join(', ') : '–';
  return `
    <tr>
      <td><div class="d-flex flex-column gap-1">
        <strong>${copyButton(emoji.name, emoji.name, 'name')}</strong>
        <small class="text-muted">${emoji.category ? copyButton(emoji.category, emoji.category, 'category') : ''}</small>
        <div><small class="text-muted">ID:</small> <code>${copyButton(emoji.id, emoji.id, 'ID')}</code></div>
        <div><small class="text-muted">Aliases: ${emoji.id_aliases?.length ? copyButton(aliasesText, aliasesText, 'aliases') : aliasesText}</small></div>
      </div></td>
      <td><div class="d-flex flex-column gap-1">${emoji.emoji_id ? `
        <img class="disc-emoji" src="https://cdn.discordapp.com/emojis/${emoji.emoji_id}.png" width="32" height="32">
        <div><code>${copyButton(emoji.emoji_id, emoji.emoji_id, 'Discord ID')}</code></div>
        <small class="text-muted">Server ${copyButton(emoji.emoji_server, emoji.emoji_server, 'Discord server')}</small>
        <div class="emoji-copy-actions">${copyButton('Copy Discord emoji', `<:${emoji.id}:${emoji.emoji_id}>`)}</div>` : '–'}
      </div></td>
      <td><div class="d-flex flex-column gap-1">${emoji.image ? `
        <img src="https://img.pvme.io/images/${emoji.image}" width="32" height="32">
        <div><code>${copyButton(emoji.image, emoji.image, 'image filename')}</code></div>
        <div class="emoji-copy-actions">${copyButton('Copy PVME image URL', `https://img.pvme.io/images/${emoji.image}`)}</div>` : '–'}
      </div></td>
      <td><div class="d-flex flex-column gap-1">
        ${emoji.preset_slot != null ? `<small><strong>${copyButton(`${ITEM_TYPE_LABELS[emoji.preset_slot] ?? 'Slot'} (${emoji.preset_slot})`, emoji.preset_slot, 'preset slot')}</strong></small>` : ''}
        ${emoji.preset_type ? `<small class="text-muted">Type: ${copyButton(emoji.preset_type, emoji.preset_type, 'preset type')}</small>` : ''}
      </div></td>
    </tr>`;
}

function applyEmojiFilter() {
  const terms = ($('#search-emojis').val() || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const filters = Object.fromEntries(FILTER_KEYS.map(key => [key, document.getElementById(`filter-${key}`)?.value || '']));
  matchingEmojis = allEmojis.filter(emoji =>
    terms.every(term => searchableEmojiText(emoji).includes(term)) &&
    (!filters.category || emoji.category === filters.category) &&
    (!filters.server || String(emoji.emoji_server) === filters.server) &&
    (!filters.type || emoji.preset_type === filters.type) &&
    (!filters.slot || (emoji.preset_slot != null && String(emoji.preset_slot) === filters.slot)) &&
    matchesSource(emoji, filters.source));
  renderedCount = 0;
  clearRenderedEmojis();
  const empty = document.getElementById('emoji-empty');
  if (empty) empty.hidden = matchingEmojis.length !== 0;
  renderNextEmojiPage();
}

function emojiCard(emoji) {
  const image = emoji.image ? `https://img.pvme.io/images/${emoji.image}` : emoji.emoji_id ? `https://cdn.discordapp.com/emojis/${emoji.emoji_id}.png` : '';
  const detail = (label, value) => `<div><dt>${label}:</dt> <dd>${value}</dd></div>`;
  return `<article class="emoji-card">
    <div class="emoji-card-preview">${image ? `<img src="${escapeAttr(image)}" alt="${escapeAttr(emoji.name)}" loading="lazy" width="64" height="64">` : '<span class="text-muted">No image</span>'}</div>
    <div class="emoji-card-content">
      <h2>${copyButton(emoji.name, emoji.name, 'name')}</h2>
      <div><strong>ID:</strong> <code>${copyButton(emoji.id, emoji.id, 'ID')}</code></div>
      <details><summary>Details &amp; copy</summary><dl class="emoji-card-data">
        ${detail('Category', emoji.category ? copyButton(emoji.category, emoji.category, 'category') : 'Uncategorised')}
        ${emoji.id_aliases?.length ? detail('Aliases', copyButton(emoji.id_aliases.join(', '), emoji.id_aliases.join(', '), 'aliases')) : ''}
        ${emoji.emoji_id ? detail('Discord server', copyButton(emoji.emoji_server, emoji.emoji_server, 'Discord server')) + detail('Discord ID', copyButton(emoji.emoji_id, emoji.emoji_id, 'Discord ID')) : ''}
        ${emoji.image ? detail('Image', copyButton(emoji.image, emoji.image, 'image filename')) : ''}
        ${emoji.preset_type ? detail('Preset type', copyButton(emoji.preset_type, emoji.preset_type, 'preset type')) : ''}
        ${emoji.preset_slot != null ? detail('Preset slot', copyButton(`${ITEM_TYPE_LABELS[emoji.preset_slot] ?? 'Slot'} (${emoji.preset_slot})`, emoji.preset_slot, 'preset slot')) : ''}
      </dl><div class="emoji-card-actions">
        ${emoji.emoji_id ? copyButton('Copy Discord emoji', `<:${emoji.id}:${emoji.emoji_id}>`) : ''}
        ${emoji.image ? copyButton('Copy PVME image URL', `https://img.pvme.io/images/${emoji.image}`) : ''}
      </div></details>
    </div>
  </article>`;
}

function clearRenderedEmojis() {
  document.querySelectorAll('#nav-emojis [data-popover-ready]').forEach(el => bootstrap.Popover.getInstance?.(el)?.dispose());
  $('#table-emojis tbody').empty();
  document.getElementById('emoji-cards')?.replaceChildren();
}

function renderEmojiBatch(emojis) {
  if (emojiLayout === 'cards') document.getElementById('emoji-cards')?.insertAdjacentHTML('beforeend', emojis.map(emojiCard).join(''));
  else $('#table-emojis tbody').append(emojis.map(emojiRow).join(''));
  enhanceEmojiRows();
}

function setEmojiLayout(layout, updateURL = true) {
  emojiLayout = layout;
  document.getElementById('table-emojis').hidden = layout === 'cards';
  document.getElementById('emoji-cards').hidden = layout !== 'cards';
  for (const value of ['cards', 'rows']) {
    const button = document.getElementById(`emoji-layout-${value}`);
    button.classList.toggle('active', value === layout);
    button.setAttribute('aria-pressed', String(value === layout));
  }
  if (updateURL) {
    const url = new URL(window.location.href);
    if (layout === 'rows') url.searchParams.set('view', 'rows');
    else url.searchParams.delete('view');
    history.replaceState(null, '', url);
  }
  clearRenderedEmojis();
  renderEmojiBatch(matchingEmojis.slice(0, renderedCount));
  updateEmojiListStatus();
}

function searchableEmojiText(emoji) {
  return [emoji.name, emoji.id, ...(emoji.id_aliases || []), emoji.emoji_id, emoji.emoji_server, emoji.image, emoji.preset_type,
    emoji.category, ITEM_TYPE_LABELS[emoji.preset_slot], emoji.preset_slot]
    .filter(value => value != null).join(' ').toLowerCase();
}

const FILTER_KEYS = ['category', 'server', 'type', 'slot', 'source'];

function matchesSource(emoji, source) {
  switch (source) {
    case 'discord': return Boolean(emoji.emoji_id);
    case 'pvme': return Boolean(emoji.image);
    case 'both': return Boolean(emoji.emoji_id && emoji.image);
    case 'discord-only': return Boolean(emoji.emoji_id && !emoji.image);
    case 'pvme-only': return Boolean(emoji.image && !emoji.emoji_id);
    default: return true;
  }
}

function populateFilterOptions() {
  const fields = { category: 'category', server: 'emoji_server', type: 'preset_type', slot: 'preset_slot' };
  for (const [key, field] of Object.entries(fields)) {
    const select = document.getElementById(`filter-${key}`);
    if (!select) continue;
    const selected = select.value;
    select.options.length = 1;
    const values = [...new Set(allEmojis.map(emoji => emoji[field]).filter(value => value != null && value !== '').map(String))];
    values.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    for (const value of values) {
      const label = key === 'slot' ? (ITEM_TYPE_LABELS[value] ?? `Slot ${value}`) : key === 'server' ? `Server ${value}` : value;
      select.add(new Option(label, value));
    }
    select.value = selected;
  }
  const params = new URLSearchParams(window.location.search);
  for (const key of FILTER_KEYS) {
    const select = document.getElementById(`filter-${key}`);
    const value = params.get(key);
    if (select && value && [...select.options].some(option => option.value === value)) select.value = value;
  }
}

function updateFilterURL() {
  const url = new URL(window.location.href);
  for (const key of FILTER_KEYS) {
    const value = document.getElementById(`filter-${key}`)?.value;
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  history.replaceState(null, '', url);
}

export function clearEmojiFilters() {
  for (const key of FILTER_KEYS) {
    const select = document.getElementById(`filter-${key}`);
    if (select) select.value = '';
  }
  updateFilterURL();
  applyEmojiFilter();
}

function renderNextEmojiPage() {
  if (renderedCount >= matchingEmojis.length) {
    updateEmojiListStatus();
    return;
  }
  const nextPage = matchingEmojis.slice(renderedCount, renderedCount + PAGE_SIZE);
  renderEmojiBatch(nextPage);
  renderedCount += nextPage.length;
  updateEmojiListStatus();
}

function updateEmojiListStatus() {
  const activeFilters = FILTER_KEYS.filter(key => document.getElementById(`filter-${key}`)?.value).length;
  const filterCount = document.getElementById('emoji-filter-count');
  if (filterCount) filterCount.textContent = activeFilters ? ` · ${activeFilters} active` : '';
  if (document.getElementById('nav-servers')?.classList.contains('active')) return;
  const remaining = matchingEmojis.length - renderedCount;
  $('#count-emojis').text(`${matchingEmojis.length.toLocaleString()} icons`);
  const summary = document.getElementById('emoji-results-summary');
  if (summary) summary.textContent = `${renderedCount.toLocaleString()} shown`;
  const controls = document.getElementById('emoji-pagination');
  const loadMore = document.getElementById('load-more-emojis');
  if (!controls || !loadMore) return;
  controls.hidden = remaining === 0;
  loadMore.textContent = `Load ${Math.min(PAGE_SIZE, remaining)} more (${remaining} remaining)`;
}

function setupPagination() {
  const loadMore = document.getElementById('load-more-emojis');
  const sentinel = document.getElementById('emoji-pagination-sentinel');
  if (!loadMore || !sentinel) return;
  loadMore.addEventListener('click', renderNextEmojiPage);
  if (!('IntersectionObserver' in window)) return;
  paginationObserver?.disconnect();
  paginationObserver = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) renderNextEmojiPage();
  }, { rootMargin: '240px 0px' });
  paginationObserver.observe(sentinel);
}

function copyButton(label, value, field) {
  const description = field ? `Copy ${field}: ${value}` : label;
  return `<button type="button" ${copyCell(value)} aria-label="${escapeAttr(description)}">${escapeAttr(label)}</button>`;
}

function copyCell(value) {
  if (value == null || value === '') return '';
  return `class="copyable" role="button" data-copy="${escapeAttr(value)}" data-bs-toggle="popover" data-bs-custom-class="emoji-copy-popover" data-bs-trigger="hover" data-bs-placement="top" data-bs-content="Copy"`;
}

export function tableIcon(emoji, { lazy = false } = {}) {
  const name = escapeAttr(emoji.name);
  const src = emoji.emoji_id
    ? `https://cdn.discordapp.com/emojis/${emoji.emoji_id}.webp?v=1`
    : `https://img.pvme.io/images/${emoji.image}`;
  return `<img title="${name}" alt="${name}" class="disc-emoji" ${lazy ? 'loading="lazy"' : ''} src="${escapeAttr(src)}">`;
}

function escapeAttr(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function enhanceEmojiRows() {
  document.querySelectorAll('#nav-emojis [data-copy]:not([data-copy-ready])').forEach(el => {
    el.dataset.copyReady = '';
    el.addEventListener('click', () => {
      navigator.clipboard.writeText(el.dataset.copy);
      const popover = bootstrap.Popover.getInstance(el);
      if (popover) {
        popover.setContent({ '.popover-body': 'Copied!' });
        setTimeout(() => popover.setContent({ '.popover-body': 'Copy' }), 800);
      }
    });
  });
  document.querySelectorAll('#nav-emojis [data-bs-toggle="popover"]:not([data-popover-ready])').forEach(el => {
    el.dataset.popoverReady = '';
    new bootstrap.Popover(el);
  });
}

document.addEventListener('DOMContentLoaded', setupPagination, { once: true });
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('toggle-emoji-filters')?.addEventListener('click', event => {
    const button = event.currentTarget;
    const expanded = button.getAttribute('aria-expanded') !== 'true';
    button.setAttribute('aria-expanded', String(expanded));
    document.getElementById('emoji-filter-panel').hidden = !expanded;
  });
  setEmojiLayout(emojiLayout, false);
  for (const layout of ['cards', 'rows']) document.getElementById(`emoji-layout-${layout}`)?.addEventListener('click', () => setEmojiLayout(layout));
  document.addEventListener('clear-emoji-filters', clearEmojiFilters);
  document.getElementById('search-emojis')?.addEventListener('input', applyEmojiFilter);
  for (const key of FILTER_KEYS) {
    document.getElementById(`filter-${key}`)?.addEventListener('change', () => {
      updateFilterURL();
      applyEmojiFilter();
    });
  }
  document.getElementById('clear-emoji-filters')?.addEventListener('click', () => {
    const search = document.getElementById('search-emojis');
    if (search) {
      search.value = '';
      search.dispatchEvent(new Event('input', { bubbles: true }));
    }
    clearEmojiFilters();
    search?.focus();
  });
}, { once: true });
