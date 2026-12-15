import { tableIcon } from './emojis.js';

export function populateCategories(categories) {
  const body = document.querySelector('#table-categories tbody');
  let discordTotal = 0;
  let imageTotal = 0;

  for (const { name, emojis } of categories) {
    const discord = emojis.filter(emoji => emoji.emoji_id).length;
    discordTotal += discord;
    imageTotal += emojis.length - discord;

    const row = body.insertRow();
    const heading = document.createElement('th');
    heading.scope = 'row';
    heading.textContent = name;
    row.append(heading);
    for (const count of [discord, emojis.length]) {
      row.insertCell().textContent = count.toLocaleString();
    }
    row.insertCell().innerHTML = emojis.map(emoji => tableIcon(emoji, { lazy: true })).join(' ');
  }

  document.getElementById('category-summary').textContent =
    `${categories.length.toLocaleString()} categories · ${discordTotal.toLocaleString()} Discord emojis · ${imageTotal.toLocaleString()} image-only icons`;
}
