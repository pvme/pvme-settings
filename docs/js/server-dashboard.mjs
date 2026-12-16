export const capacity = 50;
const groupNames = ['Gear', 'Abilities', 'Ammo', 'Combat Support', 'NPCs & Pets',
  'Items & Resources', 'Miscellaneous', 'Reserved Servers'];

function categoryGroup(name) {
  const prefix = name.split(' - ')[0];
  if (['Gear', 'Abilities', 'Ammo'].includes(prefix)) return prefix;
  if (['Prayers', 'Relics', 'Invention & Perks', 'Summoning', 'Consumables'].includes(name)) return 'Combat Support';
  if (['NPCs', 'Pets'].includes(name)) return 'NPCs & Pets';
  if (['Drops & Skilling Resources', 'Currencies', 'Clue Scrolls', 'Teleport Items',
    'Clue Scrolls & Teleport Items'].includes(name)) return 'Items & Resources';
  return 'Miscellaneous';
}

export function allocation(ids, categories) {
  const servers = new Map(ids.map(id => [String(id), { id, count: 0 }]));
  const groups = new Map(groupNames.map(name => [name, { name, rows: [], servers: new Set(), count: 0 }]));
  let total = 0;
  for (const { name, emojis } of categories) {
    const group = groups.get(categoryGroup(name));
    const shares = new Map();
    let count = 0;
    for (const emoji of emojis) {
      if (!emoji.emoji_id) continue;
      total++;
      const server = servers.get(String(emoji.emoji_server));
      if (!server) continue;
      count++;
      server.count++;
      shares.set(server, (shares.get(server) || 0) + 1);
      group.servers.add(server);
    }
    group.count += count;
    const label = name.startsWith(group.name + ' - ') ? name.slice(group.name.length + 3) : name;
    group.rows.push({ label, count, shares });
  }
  const reserved = groups.get('Reserved Servers');
  const shares = new Map();
  let full = 0, occupied = 0, assigned = 0;
  const overflow = [];
  for (const server of servers.values()) {
    if (!server.count) {
      reserved.servers.add(server);
      shares.set(server, 0);
    }
    if (server.count >= capacity) full++;
    if (server.count > capacity) overflow.push(server);
    occupied += Math.min(capacity, server.count);
    assigned += server.count;
  }
  reserved.rows.push({ label: 'Reserved', count: 0, shares });
  return { groups, total, full, empty: shares.size, occupied, assigned, overflow, size: servers.size };
}

function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function bar(server, share) {
  const { id, count } = server;
  const node = element('span', id);
  node.className = 'server-bar ' + (share >= capacity ? 'full' : share ? 'partial' : 'empty');
  node.style.setProperty('--usage', Math.min(100, share / capacity * 100) + '%');
  node.title = `Server ${id} · ${share} in this category · ${count}/${capacity} total · ${Math.max(0, capacity - count)} slots available`;
  node.tabIndex = 0;
  node.setAttribute('role', 'img');
  node.setAttribute('aria-label', node.title);
  return node;
}

export function renderDashboard(root, ids, categories) {
  const { groups, total, size, full, empty, occupied, assigned, overflow } = allocation(ids, categories);
  const slots = size * capacity;
  const metrics = root.querySelector('dl');
  for (const [label, value] of [
    ['Discord emojis', total], ['Servers', size], ['Full', full], ['Partial', size - full - empty],
    ['Empty', empty], ['Occupied slots', occupied], ['Available slots', slots - occupied],
    ['Utilisation', slots ? (100 * occupied / slots).toFixed(1) + '%' : '—']
  ]) {
    const metric = element('div');
    metric.append(element('dt', label), element('dd', value.toLocaleString()));
    metrics.append(metric);
  }
  const notes = overflow.map(s => 'Server ' + s.id + ' has ' + s.count + ' assignments for ' + capacity + ' slots.');
  if (assigned < total) notes.push((total - assigned) + ' emojis have no registered server.');
  if (notes.length) {
    const warning = element('p', notes.join(' '));
    warning.className = 'small text-warning mb-2';
    metrics.after(warning);
  }

  const table = root.querySelector('table');
  for (const group of groups.values()) {
    if (!group.rows.length) continue;
    const body = table.createTBody();
    const heading = body.insertRow();
    const title = element('th', group.name);
    title.scope = 'rowgroup';
    heading.append(title, element('td', group.count.toLocaleString()), element('td', group.servers.size), element('td'));
    for (const { label, count, shares } of group.rows) {
      const row = body.insertRow();
      const name = element('th', label);
      name.scope = 'row';
      row.append(name, element('td', count.toLocaleString()), element('td', shares.size));
      const bars = element('div');
      bars.className = 'server-bars';
      const sorted = [...shares].sort(([a], [b]) => a.id - b.id);
      for (const [server, share] of sorted) {
        bars.append(bar(server, share));
      }
      row.insertCell().append(bars);
    }
  }
}
