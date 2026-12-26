// The update popup, and checking for updates. settings.js loads this for whoever
// manages the wiki on the server's computer; settings.html loads it directly.

const VeryWikiUpdate = (() => {
  const SKIPPED = 'verywiki-skipped-update';

  if (!document.querySelector('link[href="/update.css"]')) {
    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = '/update.css';
    document.head.appendChild(style);
  }

  async function request(url, options) {
    let response;
    try {
      response = await fetch(url, options);
    } catch {
      throw new Error('Could not reach the wiki server.');
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'The update check failed.');
    return data;
  }

  const check = fresh => request(`/api/update${fresh ? '?fresh=1' : ''}`);
  const install = () => request('/api/update', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}'
  });

  // Release notes are shown as plain text, without the Markdown marks
  const plain = notes => notes.replace(/\r/g, '')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|`/g, '')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .trim();

  function make(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }

  // info is the answer from /api/update. An example installs nothing.
  function popup(info, { example = false } = {}) {
    if (document.querySelector('.glass')) return;
    const dialog = make('dialog', 'glass');
    dialog.setAttribute('aria-labelledby', 'glassTitle');

    const icon = make('div', 'glass-icon');
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 11l5 5 5-5M6 20h12"/></svg>';
    const title = make('h2', '', 'Update available');
    title.id = 'glassTitle';
    const version = make('p', 'glass-version', `VeryWiki ${info.current} → ${info.latest}`);
    if (example) version.appendChild(make('span', 'glass-tag', 'Example'));
    const notes = make('div', 'glass-notes', plain(info.notes || '') || 'No release notes.');
    notes.tabIndex = 0;
    const status = make('p', 'glass-status');
    status.setAttribute('role', 'status');
    const actions = make('div', 'glass-actions');
    const later = make('button', 'glass-button', 'Later');
    const update = make('button', 'glass-button glass-primary', 'Update now');
    later.type = update.type = 'button';
    update.autofocus = true;
    actions.append(later, update);
    dialog.append(icon, title, version, notes, status, actions);

    if (!example && !info.canInstall) {
      update.hidden = true;
      status.textContent = 'Open the wiki on the computer running it to install this.';
    }

    let busy = false;
    let done = false;
    const close = () => dialog.close();

    later.addEventListener('click', () => {
      // Not shown by itself again until there is a newer version still
      if (!example && !done) {
        try { localStorage.setItem(SKIPPED, info.latest); } catch {}
      }
      close();
    });
    // Escape must not hide an installation that is still running
    dialog.addEventListener('cancel', e => { if (busy) e.preventDefault(); });
    dialog.addEventListener('close', () => { if (busy) dialog.showModal(); else dialog.remove(); });

    update.addEventListener('click', async () => {
      if (done) return close();
      busy = true;
      update.disabled = later.disabled = true;
      dialog.classList.add('glass-busy');
      status.classList.remove('glass-error');
      status.textContent = 'Downloading and installing…';
      try {
        const result = example
          ? await new Promise(resolve => setTimeout(resolve, 2200, {}))
          : await install();
        done = true;
        title.textContent = example ? 'That’s how it looks' : 'Update installed';
        status.textContent = example
          ? 'This was only an example. Nothing was downloaded or changed.'
          : 'Close VeryWiki and start it again to finish.'
            + (result.npmFailed ? ' First run “npm install” in the VeryWiki folder.' : '')
            + (result.backup ? ` The old files are in ${result.backup}.` : '');
        notes.hidden = true;
        later.hidden = true;
        update.textContent = 'Done';
      } catch (err) {
        status.classList.add('glass-error');
        status.textContent = err.message;
        later.disabled = false;
        update.textContent = 'Try again';
      }
      busy = false;
      update.disabled = false;
      dialog.classList.remove('glass-busy');
    });

    // The highlight on the glass follows the pointer
    dialog.addEventListener('pointermove', e => {
      const box = dialog.getBoundingClientRect();
      dialog.style.setProperty('--glass-x', `${e.clientX - box.left}px`);
      dialog.style.setProperty('--glass-y', `${e.clientY - box.top}px`);
    });

    document.body.appendChild(dialog);
    dialog.showModal();
  }

  function example() {
    const current = '3.5.1';
    popup({
      current,
      latest: '9.9.9',
      notes: '## What’s new\n- A glass-style update popup\n- Check for updates from Settings\n- Your articles, images and accounts are kept'
    }, { example: true });
  }

  // Once per page: quietly offers a newer version that has not been put off
  async function auto() {
    // Not while someone is writing
    if (window.location.pathname.startsWith('/main/')) return;
    if (!VeryWikiSettings.load().autoUpdateCheck) return;
    try {
      const info = await check();
      let skipped;
      try { skipped = localStorage.getItem(SKIPPED); } catch {}
      if (info.available && info.latest !== skipped && !document.querySelector('dialog[open]')) popup(info);
    } catch (err) {
      console.warn('Could not check for updates', err);
    }
  }

  const site = window.VeryWikiSite;
  if (site?.setupDone && site.canManage && site.isLocal) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', auto);
    else auto();
  }

  return { check, popup, example };
})();
