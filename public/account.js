// Login state in the browser. Load on every page. Fills <span class="account-links">
// and runs the login and signup forms. Pages with account links load dialog.js
// first. Styled by settings.css.

const VeryWikiAccount = (() => {
  // Sends JSON to the server and throws an Error with a readable message on failure
  async function post(url, body = {}) {
    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
    } catch {
      throw new Error('Could not reach the server.');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `The server answered with status ${res.status}.`);
    return data;
  }

  // Whether this wiki uses accounts
  function enabled() {
    return window.VeryWikiSite?.mode === 'advanced';
  }

  // The username, null when logged out, or undefined if the server cannot say
  async function fetchUsername() {
    try {
      const res = await fetch('/api/me');
      if (res.ok) return (await res.json()).username;
    } catch (err) {
      console.warn('Could not check the login', err);
    }
  }

  let request;
  function current() {
    request ||= fetchUsername();
    return request;
  }

  // A chosen image file as base64 text, for the wiki's logo
  function readImage(file) {
    if (file.size > 2 * 1024 * 1024) return Promise.reject(new Error('The logo is too large (2 MB at most).'));
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
      reader.onerror = () => reject(new Error('The logo file could not be read.'));
      reader.readAsDataURL(file);
    });
  }

  // The login or signup page, set to come back to `next` afterwards
  function pageUrl(page, next) {
    return `/${page}.html?next=${encodeURIComponent(next)}`;
  }

  // Where to go after logging in. Only addresses on this site are followed.
  function nextUrl() {
    const next = new URLSearchParams(window.location.search).get('next') || '/';
    try {
      const url = new URL(next, window.location.origin);
      if (url.origin === window.location.origin) return url.href;
    } catch {}
    return '/';
  }

  function link(text, href) {
    const a = document.createElement('a');
    a.href = href;
    a.textContent = text;
    return a;
  }

  async function showLinks() {
    const places = document.querySelectorAll('.account-links');
    // A Simple wiki, or one not set up yet, shows no account links
    if (!places.length || !enabled()) return;
    const username = await current();
    if (username === undefined) return;

    const here = window.location.pathname + window.location.search;
    for (const place of places) {
      if (username === null) {
        place.replaceChildren(link('Log in', pageUrl('login', here)), link('Sign up', pageUrl('signup', here)));
        continue;
      }
      const name = link(username, '/settings.html');
      name.title = 'Account settings';
      const logout = document.createElement('button');
      logout.type = 'button';
      logout.textContent = 'Log out';
      logout.addEventListener('click', async () => {
        const sure = await VeryWikiDialog.confirm({
          title: 'Sign out?',
          message: 'Are you sure you want to sign out?',
          confirmText: 'Sign out'
        });
        if (!sure) return;
        try {
          await post('/api/logout');
          window.location.reload();
        } catch (err) {
          VeryWikiDialog.notice('Could not sign out', err.message);
        }
      });
      place.replaceChildren(name, logout);
    }
  }

  // For login.html and signup.html, which hold a form with id "accountForm"
  function setUpForm(endpoint, otherPage) {
    if (window.VeryWikiSite?.mode === 'simple') {
      window.location.replace('/');
      return;
    }
    const form = document.getElementById('accountForm');
    const button = form.querySelector('button');
    const error = document.getElementById('error');
    document.getElementById('otherPage').href = pageUrl(otherPage, nextUrl());

    form.addEventListener('submit', async e => {
      e.preventDefault();
      const { username, password, repeatPassword } = form.elements;
      if (repeatPassword && repeatPassword.value !== password.value) {
        error.textContent = 'The passwords do not match.';
        return;
      }
      error.textContent = '';
      button.disabled = true;
      try {
        await post(endpoint, { username: username.value.trim(), password: password.value });
        // replace() keeps the Back button from returning to this form
        window.location.replace(nextUrl());
      } catch (err) {
        error.textContent = err.message;
        button.disabled = false;
      }
    });
  }

  document.addEventListener('DOMContentLoaded', showLinks);
  // The login may have changed before returning with the Back button
  window.addEventListener('pageshow', e => {
    if (!e.persisted) return;
    request = undefined;
    showLinks();
  });

  return { post, enabled, current, readImage, pageUrl, setUpForm };
})();
