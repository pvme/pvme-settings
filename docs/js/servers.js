import { capacity, renderDashboard } from './server-dashboard.mjs';

export function populateServers(servers, categories) {
  const buttons = document.querySelectorAll('#nav-servers button[aria-controls]');
  for (const button of buttons) {
    button.addEventListener('click', () => {
      for (const option of buttons) {
        const selected = option === button;
        option.classList.toggle('active', selected);
        option.setAttribute('aria-pressed', String(selected));
        document.getElementById(option.getAttribute('aria-controls')).hidden = !selected;
      }
    });
  }
  renderDashboard(document.getElementById('server-dashboard'), Object.keys(servers), categories);
  const table = document.querySelector('#table-servers tbody');
  const categoryServers = new Map();
  for (const [serverID, { categories = [] }] of Object.entries(servers)) {
    for (const category of categories) {
      if (!categoryServers.has(category)) categoryServers.set(category, []);
      categoryServers.get(category).push(serverID);
    }
  }

  for (const [serverID, serverData] of Object.entries(servers)) {
    const emojiCount = serverData.emojis.length;
    const freeSlots = Math.max(0, capacity - emojiCount);
    const usage = Math.min(100, emojiCount / capacity * 100);
    const capacityState = usage === 100 ? 'full' : usage >= 90 ? 'nearly-full' : 'available';
    table.insertAdjacentHTML('beforeend', `
      <tr>
        <th scope="row">
          <div class="server-details">
            <div class="server-details-line">
              <span class="server-name"><span class="server-number">Server ${serverID}</span></span>
              <a class="server-join" href="${serverData.url}" aria-label="Join server ${serverID} (opens in a new tab)" target="_blank" rel="noopener"><i class="bi bi-box-arrow-up-right" aria-hidden="true"></i></a>
            </div>
            <div class="server-details-line server-capacity">
              <span>${emojiCount} / ${capacity} icons</span>
              <span>${freeSlots} free</span>
            </div>
            <div class="server-capacity-track ${capacityState}" aria-hidden="true">
              <div class="server-capacity-fill" style="width: ${usage}%"></div>
            </div>
          </div>
        </th>
        <td><div class="server-icons">${serverData.emojis.join(' ')}</div></td>
      </tr>
    `);
    const labels = Array.from(serverData.categories ?? [], category => {
      const group = categoryServers.get(category);
      return group.length > 1 ? `${category} ${group.indexOf(serverID) + 1}` : category;
    });
    const name = labels.join(' · ') || 'Reserved';
    const row = table.lastElementChild;
    const title = row.querySelector('.server-name');
    const label = document.createElement('span');
    label.textContent = name;
    title.append(label);
    title.classList.add('has-name');
    row.querySelector('.server-join').setAttribute(
      'aria-label', `Join ${name} (Server ${serverID}, opens in a new tab)`
    );
  }
}
