// Display settings, saved in this browser. Load in <head> on every page, after
// /site.js, so that they apply before the page is drawn. Styled by settings.css.
// Also shows the wiki's name, bio, logo and contact, and opens the setup window.

const VeryWikiSettings = (() => {
  const KEY = 'verywiki-settings';
  const DEFAULTS = Object.freeze({
    darkMode: false,
    textSize: 'default',
    infoboxSize: 'default',
    miniInfoboxSize: 'default',
    homeLogoSize: 'default',
    hideGuide: false,
    displayNames: true,
    hideToc: false,
    autoUpdateCheck: true,
    tocClosed: false // set by the button on article pages
  });
  const TEXT_SCALES = { small: 0.875, default: 1, large: 1.15, xlarge: 1.3 };
  // null leaves the article page's own column layout in charge
  const INFOBOX_WIDTHS = { small: '180px', default: null, large: '320px', xlarge: '420px' };
  const MINI_WIDTHS = { small: '120px', default: '160px', large: '240px', xlarge: '320px' };
  // null leaves the home page's own logo size and layout in charge
  const HOME_LOGO_WIDTHS = { default: null, large: '200px', xlarge: '300px' };
  const SIZES = {
    textSize: TEXT_SCALES,
    infoboxSize: INFOBOX_WIDTHS,
    miniInfoboxSize: MINI_WIDTHS,
    homeLogoSize: HOME_LOGO_WIDTHS
  };

  const LOGO = '/assets/branding/VeryWikiLogo.png';
  const LIGHT_LOGO = '/assets/branding/VeryWikiLogoLight.png';
  let lightLogo; // loads the light logo the first time dark mode needs it
  let lightLogoLoaded = false;

  // Dark mode shows the light logo on every <img class="logo">. The standard
  // logo stays if the light one cannot be loaded.
  // The wiki's own settings, from /site.js
  const site = window.VeryWikiSite;

  function applyLogo() {
    const dark = document.documentElement.dataset.theme === 'dark';
    if (dark && !lightLogo && !site?.logo && !site?.lightLogo) {
      lightLogo = new Image();
      lightLogo.onload = () => { lightLogoLoaded = true; applyLogo(); };
      lightLogo.src = LIGHT_LOGO;
    }
    // The wiki's own logos come first. Without a light one, its main logo is
    // used in both themes.
    let src = site?.logo || LOGO;
    if (dark) src = site?.lightLogo || site?.logo || (lightLogoLoaded ? LIGHT_LOGO : LOGO);
    document.querySelectorAll('img.logo').forEach(img => {
      if (img.getAttribute('src') !== src) img.setAttribute('src', src);
    });
  }

  // Fills in elements marked data-wiki, and replaces "VeryWiki" in the page title
  function applyIdentity() {
    if (!site) return;
    const each = (selector, change) => document.querySelectorAll(selector).forEach(change);
    document.title = document.title.replace('VeryWiki', () => site.name);
    each('[data-wiki="name"]', el => { el.textContent = site.name; });
    each('[data-wiki="bio"]', el => { el.textContent = site.bio; el.hidden = !site.bio; });
    each('[data-wiki="contactLine"]', el => { el.hidden = !site.contact; });
    each('[data-wiki="contact"]', el => {
      el.textContent = site.contact;
      el.href = `mailto:${site.contact}`;
    });
    each('img.logo[alt^="VeryWiki"]', img => { img.alt = img.alt.replace('VeryWiki', () => site.name); });
    if (site.logo) {
      const icon = document.createElement('link');
      icon.rel = 'icon';
      icon.href = site.logo;
      document.head.appendChild(icon);
    }
  }

  // The setup window is only loaded while the wiki still needs it
  function loadSetup() {
    if (!site || site.setupDone) return;
    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = '/setup.css';
    const script = document.createElement('script');
    script.src = '/setup.js';
    document.head.append(style, script);
  }

  // Only whoever manages the wiki, on its own computer, is told about updates
  function loadUpdater() {
    if (window.VeryWikiUpdate || !site?.setupDone || !site.canManage || !site.isLocal) return;
    const script = document.createElement('script');
    script.src = '/update.js';
    document.head.appendChild(script);
  }

  // Used when storage is blocked, so changes still apply to the open page
  let fallback = {};

  function load() {
    let saved = fallback;
    try {
      saved = JSON.parse(localStorage.getItem(KEY)) || {};
    } catch {}

    const settings = { ...DEFAULTS };
    for (const [name, standard] of Object.entries(DEFAULTS)) {
      const value = saved[name];
      const valid = name in SIZES ? Object.hasOwn(SIZES[name], value) : typeof value === typeof standard;
      if (valid) settings[name] = value;
    }
    return settings;
  }

  function apply() {
    const settings = load();
    const root = document.documentElement;
    root.dataset.theme = settings.darkMode ? 'dark' : 'light';
    root.style.setProperty('--text-scale', TEXT_SCALES[settings.textSize]);
    root.style.setProperty('--mini-infobox-width', MINI_WIDTHS[settings.miniInfoboxSize]);

    const width = INFOBOX_WIDTHS[settings.infoboxSize];
    root.toggleAttribute('data-infobox-sized', Boolean(width));
    if (width) root.style.setProperty('--infobox-width', width);
    else root.style.removeProperty('--infobox-width');

    const logoWidth = HOME_LOGO_WIDTHS[settings.homeLogoSize];
    root.toggleAttribute('data-home-logo-sized', Boolean(logoWidth));
    if (logoWidth) root.style.setProperty('--home-logo-width', logoWidth);
    else root.style.removeProperty('--home-logo-width');

    root.toggleAttribute('data-toc-hidden', settings.hideToc);
    root.toggleAttribute('data-toc-closed', settings.tocClosed);

    applyLogo();
    document.dispatchEvent(new Event('verywiki-settings'));
  }

  // Returns false if the settings could not be saved
  function save(changes) {
    fallback = { ...load(), ...changes };
    let saved = true;
    try {
      localStorage.setItem(KEY, JSON.stringify(fallback));
    } catch (err) {
      console.warn('Could not save settings', err);
      saved = false;
    }
    apply();
    return saved;
  }

  function reset() {
    return save(DEFAULTS);
  }

  // Keep up with changes made in another tab, or before returning with the Back button
  window.addEventListener('storage', e => { if (e.key === KEY || e.key === null) apply(); });
  window.addEventListener('pageshow', e => { if (e.persisted) apply(); });

  apply();
  // This script runs before the page body, so the logos appear later
  document.addEventListener('DOMContentLoaded', () => {
    applyIdentity();
    applyLogo();
    // The image viewer has no popup styles, and is not a place to start from
    if (!document.getElementById('viewerImg')) {
      loadSetup();
      loadUpdater();
    }
  });
  return { load, save, reset };
})();
