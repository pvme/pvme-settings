import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const html = readFileSync(new URL('../docs/index.html', import.meta.url), 'utf8');
const script = readFileSync(new URL('../docs/js/emojis.js', import.meta.url), 'utf8').replaceAll('export function ', 'function ');
const icons = [
  { name: 'Ice wand', id: 'icewand', category: 'Gear - Magic', id_aliases: ['frost'], emoji_id: '123', emoji_server: 2, preset_type: 'item', preset_slot: 4, image: 'wand.png' },
  { name: 'Ice rune', id: 'icerune', category: 'Ammo - Runes', emoji_id: '456', emoji_server: 10, preset_type: 'item', preset_slot: 0 },
  { name: 'Pet', id: 'pet', category: 'Pets', image: 'pet.png' },
];

function setup(query = '?view=rows', catalogue = icons) {
  const dom = new JSDOM(html, { url: `https://example.test/${query}`, runScripts: 'outside-only' });
  const w = dom.window;
  w.$ = selector => {
    const el = w.document.querySelector(selector);
    return { val: () => el.value, focus: () => el.focus(), empty: () => el.replaceChildren(),
      append: value => el.insertAdjacentHTML('beforeend', value), text: value => { el.textContent = value; } };
  };
  w.bootstrap = { Popover: class {} };
  w.eval(script);
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  w.populateEmojis(catalogue);
  const change = (id, value, event = 'change') => {
    const el = w.document.getElementById(id);
    el.value = value;
    el.dispatchEvent(new w.Event(event, { bubbles: true }));
  };
  return { w, change, rows: () => [...w.document.querySelectorAll('#table-emojis tbody tr')].map(row => row.querySelector('strong').textContent) };
}

test('search combines category, alias, slot labels and multiple terms', () => {
  const { w, change, rows } = setup();
  change('search-emojis', 'FROST magic main-hand', 'input');
  assert.deepEqual(rows(), ['Ice wand']);
  w.close();
});

test('advanced filters toggle the compact panel without clearing selections', () => {
  const { w, change } = setup('');
  const toggle = w.document.getElementById('toggle-emoji-filters');
  const panel = w.document.getElementById('emoji-filter-panel');
  assert.equal(panel.hidden, true);
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  toggle.click();
  assert.equal(panel.hidden, false);
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  change('filter-category', 'Pets');
  assert.equal(w.document.getElementById('count-emojis').textContent, '1 icons');
  assert.equal(w.document.getElementById('emoji-results-summary').textContent, '1 shown');
  toggle.click();
  assert.equal(panel.hidden, true);
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.match(toggle.textContent, /1 active/);
  toggle.click();
  assert.equal(panel.hidden, false);
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(w.document.getElementById('filter-category').value, 'Pets');
  w.close();
});

test('filters intersect with search, preserve unrelated URL data and handle slot zero', () => {
  const { w, change, rows } = setup('?keep=yes&view=rows#emojis');
  change('search-emojis', 'ice', 'input');
  change('filter-type', 'item');
  change('filter-server', '10');
  change('filter-slot', '0');
  change('filter-source', 'discord-only');
  assert.deepEqual(rows(), ['Ice rune']);
  assert.equal(new URL(w.location.href).searchParams.get('slot'), '0');
  assert.equal(new URL(w.location.href).searchParams.get('keep'), 'yes');
  assert.equal(w.location.hash, '#emojis');
  change('filter-category', 'Pets');
  assert.deepEqual(rows(), []);
  assert.equal(w.document.getElementById('emoji-empty').hidden, false);
  w.document.getElementById('clear-emoji-filters').click();
  assert.equal(rows().length, 3);
  assert.equal(w.document.getElementById('search-emojis').value, '');
  assert.equal(new URL(w.location.href).searchParams.has('category'), false);
  w.close();
});

test('URL filters restore after catalogue loads, ignoring unknown values', () => {
  const { w, rows } = setup('?category=Gear+-+Magic&source=both&server=unknown&view=rows');
  assert.deepEqual(rows(), ['Ice wand']);
  assert.equal(w.document.getElementById('filter-server').value, '');
  w.close();
});

test('source filters distinguish inclusive and exclusive image availability', () => {
  const { w, change, rows } = setup();
  for (const [source, expected] of [['discord', ['Ice wand', 'Ice rune']], ['pvme', ['Ice wand', 'Pet']], ['both', ['Ice wand']], ['discord-only', ['Ice rune']], ['pvme-only', ['Pet']]]) {
    change('filter-source', source);
    assert.deepEqual(rows(), expected);
  }
  w.close();
});

test('changing filters resets pagination and clear restores the first page', () => {
  const many = Array.from({ length: 125 }, (_, i) => ({ ...icons[0], name: `Wand ${i}`, id: `wand${i}` })).concat(icons[2]);
  const { w, change, rows } = setup('?view=rows', many);
  assert.equal(rows().length, 100);
  w.document.getElementById('load-more-emojis').click();
  assert.equal(rows().length, 126);
  change('filter-category', 'Pets');
  assert.deepEqual(rows(), ['Pet']);
  assert.equal(w.document.getElementById('emoji-pagination').hidden, true);
  w.document.getElementById('clear-emoji-filters').click();
  assert.equal(rows().length, 100);
  assert.equal(w.document.getElementById('emoji-pagination').hidden, false);
  w.close();
});

test('layout switch preserves loaded results, filters and URL state', () => {
  const many = Array.from({ length: 125 }, (_, i) => ({ ...icons[0], name: `Wand ${i}`, id: `wand${i}` }));
  const { w, change, rows } = setup('?keep=yes&view=rows#emojis', many);
  change('filter-category', 'Gear - Magic');
  w.document.getElementById('load-more-emojis').click();
  w.document.getElementById('emoji-layout-cards').click();
  assert.equal(w.document.querySelectorAll('.emoji-card').length, 125);
  assert.equal(w.document.getElementById('table-emojis').hidden, true);
  assert.equal(w.document.getElementById('emoji-layout-cards').getAttribute('aria-pressed'), 'true');
  assert.equal(new URL(w.location.href).searchParams.has('view'), false);
  assert.equal(new URL(w.location.href).searchParams.get('category'), 'Gear - Magic');
  assert.equal(new URL(w.location.href).searchParams.get('keep'), 'yes');
  assert.equal(w.location.hash, '#emojis');
  w.document.getElementById('emoji-layout-rows').click();
  assert.equal(rows().length, 125);
  assert.equal(w.document.getElementById('emoji-cards').hidden, true);
  assert.equal(w.document.querySelectorAll('.emoji-card').length, 0);
  assert.equal(new URL(w.location.href).searchParams.get('view'), 'rows');
  w.close();
});

test('cards are the default with ID below name and remaining metadata inside details', () => {
  const { w, change } = setup('');
  const copied = [];
  Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: value => copied.push(value) } });
  w.bootstrap.Popover.getInstance = () => null;
  assert.equal(w.document.querySelectorAll('.emoji-card').length, 3);
  const content = w.document.querySelector('.emoji-card-content');
  assert.equal(content.children[0].tagName, 'H2');
  assert.equal(content.children[1].textContent, 'ID: icewand');
  assert.match(content.querySelector('details').textContent, /Category: Gear - Magic/);
  assert.equal(content.querySelector('details').open, false);
  assert.equal(w.document.querySelector('.emoji-card img').getAttribute('src'), 'https://img.pvme.io/images/wand.png');
  w.document.querySelector('.emoji-card [data-copy="icewand"]').click();
  w.document.querySelector('.emoji-card [aria-label="Copy Discord emoji"]').click();
  assert.deepEqual(copied, ['icewand', '<:icewand:123>']);
  change('filter-category', 'Pets');
  assert.equal(w.document.querySelector('.emoji-card h2').textContent, 'Pet');
  assert.equal(w.document.querySelectorAll('.emoji-card').length, 1);
  change('search-emojis', 'missing', 'input');
  assert.equal(w.document.querySelectorAll('.emoji-card').length, 0);
  assert.equal(w.document.getElementById('emoji-empty').hidden, false);
  w.document.getElementById('clear-emoji-filters').click();
  assert.equal(w.document.querySelectorAll('.emoji-card').length, 3);
  assert.equal(w.document.getElementById('emoji-cards').hidden, false);
  w.close();
});

for (const layout of ['rows', 'cards']) {
  test(`${layout} copy controls copy individual metadata and separate Discord code and image URL`, () => {
    const { w } = setup(`?view=${layout}`);
    const copied = [];
    Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: value => copied.push(value) } });
    w.bootstrap.Popover.getInstance = () => null;
    const container = w.document.querySelector(layout === 'rows' ? '#table-emojis tbody tr' : '.emoji-card');
    const expected = [
      ['Copy name: Ice wand', 'Ice wand'],
      ['Copy ID: icewand', 'icewand'],
      ['Copy category: Gear - Magic', 'Gear - Magic'],
      ['Copy aliases: frost', 'frost'],
      ['Copy Discord ID: 123', '123'],
      ['Copy Discord server: 2', '2'],
      ['Copy image filename: wand.png', 'wand.png'],
      ['Copy preset type: item', 'item'],
      ['Copy preset slot: 4', '4'],
      ['Copy Discord emoji', '<:icewand:123>'],
      ['Copy PVME image URL', 'https://img.pvme.io/images/wand.png'],
    ];
    for (const [label] of expected) {
      const button = [...container.querySelectorAll('button')].find(el => el.getAttribute('aria-label') === label);
      assert.ok(button, label);
      button.click();
    }
    assert.deepEqual(copied, expected.map(([, value]) => value));
    const zeroSlot = w.document.querySelector('[aria-label="Copy preset slot: 0"]');
    assert.ok(zeroSlot);
    zeroSlot.click();
    assert.equal(copied.at(-1), '0');
    const pet = w.document.querySelectorAll(layout === 'rows' ? '#table-emojis tbody tr' : '.emoji-card')[2];
    assert.equal(pet.querySelector('[aria-label="Copy Discord emoji"]'), null);
    assert.equal(pet.querySelector('[data-copy="undefined"]'), null);
    w.close();
  });
}
