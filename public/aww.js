// Parsing and rendering of the .aww format, shared by article.html and main/create.html.
// Needs marked and DOMPurify (in /vendor) and /site.js to be loaded first.

function parseAwwSections(text) {
  // A marker is "::name", optionally followed by text on the same line
  const markerRegex = /^::(\w+)(?:[ \t]+(.*))?$/gm;
  const markers = [...text.matchAll(markerRegex)];
  const sections = {};

  markers.forEach((marker, i) => {
    const name = marker[1];
    const end = i + 1 < markers.length ? markers[i + 1].index : text.length;
    const body = text.slice(marker.index + marker[0].length, end);
    const value = `${marker[2] || ''}${body}`.trim();
    // Repeated sections are joined so that no text is lost
    sections[name] = sections[name] ? `${sections[name]}\n\n${value}` : value;
  });

  return sections;
}

function escapeHtml(text) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return text.replace(/[&<>"']/g, c => entities[c]);
}

function parseKeyValueLines(text) {
  return text.split('\n').filter(line => line.trim() !== '').map(line => {
    const [key, ...rest] = line.split(':');
    return [key.trim(), rest.join(':').trim()];
  });
}

function imageLink(src, alt) {
  return `<a href="/image-viewer.html?img=${encodeURIComponent(src)}" target="_blank" rel="noopener">` +
         `<img class="image-link" src="${escapeHtml(src)}" alt="${escapeHtml(alt)}"></a>`;
}

// In an Advanced wiki strangers write articles, so they may not add forms, which
// could imitate a login box, or styles, which could disguise the page
const strict = window.VeryWikiSite?.mode === 'advanced';
const STRICT_RULES = {
  FORBID_TAGS: ['form', 'button', 'textarea', 'select', 'option', 'style', 'dialog'],
  FORBID_ATTR: ['style']
};
// The only classes articles need; others would borrow the wiki's own styles
const ALLOWED_CLASS = /^(mini-infobox|mini-caption|image-link|language-[\w+#.-]+)$/;

if (strict && window.DOMPurify) {
  DOMPurify.addHook('afterSanitizeAttributes', node => {
    // Task lists need their checkboxes, but no other kind of input
    if (node.nodeName === 'INPUT') {
      if (node.getAttribute('type') === 'checkbox') node.setAttribute('disabled', '');
      else node.remove();
    }
    if (node.hasAttribute?.('class')) {
      const kept = node.getAttribute('class').split(/\s+/).filter(name => ALLOWED_CLASS.test(name));
      if (kept.length) node.setAttribute('class', kept.join(' '));
      else node.removeAttribute('class');
    }
  });
}

function sanitizeHtml(html) {
  // DOMPurify removes target by default, but image links need it
  return DOMPurify.sanitize(html, { ADD_ATTR: ['target'], ...(strict ? STRICT_RULES : {}) });
}

function renderInfobox(text) {
  const html = parseKeyValueLines(text).map(([key, value]) => {
    if (/\.(png|jpe?g|gif|webp)$/i.test(value)) {
      return `<p><strong>${escapeHtml(key)}:</strong><br>${imageLink(value, key)}</p>`;
    }
    return `<p><strong>${escapeHtml(key)}:</strong> ${escapeHtml(value)}</p>`;
  }).join('');
  return sanitizeHtml(html);
}

function renderMiniInfobox(text) {
  const fields = Object.fromEntries(
    parseKeyValueLines(text).map(([key, value]) => [key.toLowerCase(), value])
  );
  const image = fields.artwork ? imageLink(fields.artwork, fields.caption || 'Mini Infobox') : '';
  const caption = fields.caption
    ? `<p class="mini-caption"><em>${escapeHtml(fields.caption)}</em></p>`
    : '';
  return `<div class="mini-infobox">${image}${caption}</div>\n`;
}

// Handled inside marked, so field values are not treated as Markdown
// and examples in code blocks are left alone
if (window.marked) {
  marked.use({
    extensions: [{
      name: 'miniinfobox',
      level: 'block',
      start(src) {
        return src.match(/^\{\{miniinfobox/mi)?.index;
      },
      tokenizer(src) {
        const match = /^\{\{miniinfobox([\s\S]*?)\}\}[ \t]*\n?/i.exec(src);
        if (match) return { type: 'miniinfobox', raw: match[0], body: match[1] };
      },
      renderer(token) {
        return renderMiniInfobox(token.body);
      }
    }]
  });
}

function renderContent(markdown) {
  return sanitizeHtml(marked.parse(markdown));
}
