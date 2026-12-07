// The first-run setup window. settings.js loads this, with setup.css, only while
// the wiki has not been set up.

(() => {
  const site = window.VeryWikiSite;
  // The standard logo, in the version that suits the theme
  const standardLogo = document.documentElement.dataset.theme === 'dark'
    ? '/assets/branding/VeryWikiLogoLight.png'
    : '/assets/branding/VeryWikiLogo.png';
  const dialog = document.createElement('dialog');
  dialog.id = 'setup';
  dialog.setAttribute('aria-labelledby', 'setupTitle');

  dialog.innerHTML = `
    <form novalidate>
      <p class="setup-progress" id="setupProgress"></p>

      <section data-step="type">
        <h2 id="setupTitle" tabindex="-1" autofocus>Welcome! What kind of wiki?</h2>
        <p class="setup-intro">You can only change this later by resetting the wiki.</p>
        <div class="setup-cards" role="radiogroup" aria-label="Type of wiki">
          <label class="setup-card">
            <input type="radio" name="mode" value="simple">
            <strong>Simple Wiki</strong>
            <span>No accounts. Anyone who can open the wiki can write articles. Good for personal use.</span>
          </label>
          <label class="setup-card">
            <input type="radio" name="mode" value="advanced">
            <strong>Advanced Wiki</strong>
            <span>People sign up and log in to write. You get the admin account. Good for fan wikis and websites.</span>
          </label>
        </div>
      </section>

      <section data-step="details" hidden>
        <h2>Make it yours</h2>
        <label class="setup-field">Wiki name
          <input type="text" name="wikiName" maxlength="60" placeholder="My Wiki" autocomplete="off">
        </label>
        <label class="setup-field">Bio <small>optional</small>
          <input type="text" name="bio" maxlength="150" autocomplete="off">
        </label>
        <div class="setup-logo">
          <img id="setupPreview" src="${standardLogo}" alt="Logo preview">
          <label class="setup-field">Logo <small>optional: PNG, JPG, GIF or WebP, 2 MB at most</small>
            <input type="file" name="logo" accept="image/png,image/jpeg,image/gif,image/webp">
          </label>
        </div>
        <div class="setup-logo">
          <img id="setupLightPreview" class="setup-on-dark" src="/assets/branding/VeryWikiLogoLight.png" alt="Dark mode logo preview">
          <label class="setup-field">Light logo for dark mode <small>optional: without it, your logo is used in both</small>
            <input type="file" name="lightLogo" accept="image/png,image/jpeg,image/gif,image/webp">
          </label>
        </div>
        <label class="setup-field">Contact email <small>optional, shown in the footer</small>
          <input type="email" name="contact" maxlength="100" autocomplete="off">
        </label>
        <label class="setup-check">
          <input type="checkbox" name="network">
          <span>Let other devices connect <small>Off: only this computer can open the wiki.</small></span>
        </label>
      </section>

      <section data-step="admin" hidden>
        <h2>Create your admin account</h2>
        <p class="setup-intro">The admin can change the wiki's details and reset it. There is no password recovery.</p>
        <label class="setup-field">Username <small>3 to 20 letters, numbers, _ or -</small>
          <input type="text" name="username" maxlength="20" autocomplete="username" autocapitalize="none" spellcheck="false">
        </label>
        <label class="setup-field">Password <small>at least 8 characters</small>
          <input type="password" name="password" maxlength="128" autocomplete="new-password">
        </label>
        <label class="setup-field">Repeat password
          <input type="password" name="repeat" maxlength="128" autocomplete="new-password">
        </label>
      </section>

      <p class="setup-error" role="alert"></p>
      <div class="setup-actions">
        <button type="button" class="setup-back">Back</button>
        <button type="submit" class="setup-next">Next</button>
      </div>
    </form>`;

  document.body.appendChild(dialog);
  // The window stays until the wiki is set up, even if Escape is pressed
  dialog.addEventListener('cancel', e => e.preventDefault());
  dialog.addEventListener('close', () => dialog.showModal());
  dialog.showModal();

  const form = dialog.querySelector('form');
  const fields = form.elements;
  const error = form.querySelector('.setup-error');
  const back = form.querySelector('.setup-back');
  const next = form.querySelector('.setup-next');
  let index = 0;
  const images = {}; // base64 text of the chosen logos
  let busy = false;

  fields.bio.value = site.bio;

  // A Simple wiki has no admin account to create
  function steps() {
    return fields.mode.value === 'advanced' ? ['type', 'details', 'admin'] : ['type', 'details'];
  }

  function show() {
    const names = steps();
    form.querySelectorAll('[data-step]').forEach(section => {
      section.hidden = section.dataset.step !== names[index];
    });
    const total = fields.mode.value === 'simple' ? 2 : 3;
    form.querySelector('#setupProgress').textContent = `Step ${index + 1} of ${total}`;
    back.hidden = index === 0;
    next.textContent = index > 0 && index === names.length - 1 ? 'Create my wiki' : 'Next';
    error.textContent = '';
  }

  function focusStep() {
    form.querySelector('[data-step]:not([hidden]) input')?.focus();
  }

  // The message for whatever is missing on the current step, if anything
  function problem() {
    const step = steps()[index];
    if (step === 'type') return fields.mode.value ? '' : 'Choose a type of wiki.';
    if (step === 'details') {
      if (!fields.wikiName.value.trim()) return 'Give your wiki a name.';
      return fields.contact.validity.valid ? '' : 'Enter a valid contact email, or leave it blank.';
    }
    if (!/^[a-z0-9_-]{3,20}$/i.test(fields.username.value.trim())) return 'Usernames are 3 to 20 letters, numbers, _ or -.';
    if (fields.password.value.length < 8) return 'The password needs at least 8 characters.';
    return fields.password.value === fields.repeat.value ? '' : 'The passwords do not match.';
  }

  form.addEventListener('change', e => {
    if (e.target.name === 'mode') show();
  });

  // Shows a chosen logo beside its file box and keeps it for sending
  function logoField(name, previewId) {
    const input = fields[name];
    const preview = dialog.querySelector(previewId);
    const standard = preview.getAttribute('src');
    input.addEventListener('change', async () => {
      const file = input.files[0];
      delete images[name];
      preview.src = standard;
      error.textContent = '';
      if (!file) return;
      try {
        images[name] = await VeryWikiAccount.readImage(file);
        preview.src = `data:${file.type};base64,${images[name]}`;
      } catch (err) {
        input.value = '';
        error.textContent = err.message;
      }
    });
  }
  logoField('logo', '#setupPreview');
  logoField('lightLogo', '#setupLightPreview');

  back.addEventListener('click', () => {
    index--;
    show();
    focusStep();
  });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (busy) return;
    const message = problem();
    if (message) {
      error.textContent = message;
      return;
    }
    if (index < steps().length - 1) {
      index++;
      show();
      focusStep();
      return;
    }

    busy = true;
    next.disabled = back.disabled = true;
    error.textContent = '';
    try {
      const res = await fetch('/api/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: fields.mode.value,
          name: fields.wikiName.value,
          bio: fields.bio.value,
          contact: fields.contact.value,
          ...images,
          network: fields.network.checked,
          username: fields.username.value.trim(),
          password: fields.password.value
        })
      });
      const data = await res.json().catch(() => ({}));
      // 409 with the wiki already set up means another tab got there first
      if (!res.ok && data.error !== 'This wiki has already been set up') {
        throw new Error(data.error || `The server answered with status ${res.status}.`);
      }
      window.location.replace('/');
    } catch (err) {
      error.textContent = err instanceof TypeError ? 'Could not reach the server.' : err.message;
      busy = false;
      next.disabled = back.disabled = false;
    }
  });

  show();
})();
