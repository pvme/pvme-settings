import { renderDashboard } from './server-dashboard.mjs';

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
  const table = $("#table-servers tbody")

  for (const [serverID, serverData] of Object.entries(servers)) {
    table.append(`
      <tr>
        <th scope="row">
          ${serverID}
          <div class="mt-1"><a class="btn btn-primary btn-sm" href="${serverData.url}" aria-label="Join server ${serverID}" target="_blank" rel="noopener">Join</a></div>
        </th>
        <td><div class="server-icons">${serverData.emojis.join(' ')}</div></td>
      </tr>
    `);
  }
}
