// Server-side SEO rendering for /post/<slug>.
// Google ko pehli HTML mein hi title, description, canonical aur poora content milta hai.
// Design, AdSense aur Analytics job-details.html se hi aate hain.
const SITE = 'https://edunaukri.in';
const API = 'https://coeemddusgoafawggwsl.supabase.co/rest/v1/jobs?select=*&limit=1&slug=eq.';
const KEY = 'sb_publishable_5k4N3lBwJ8QOS7sv1y11IA_uaqWCdt1';

const TAGS = new Set('a abbr b blockquote br caption code dd del div dl dt em figcaption figure h1 h2 h3 h4 h5 h6 hr i img ins li ol p pre s small span strong sub sup table tbody td tfoot th thead tr u ul'.split(' '));
const ATTRS = new Set(['href', 'src', 'alt', 'title', 'colspan', 'rowspan']);

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const escText = s => s.replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Sirf allowed tags aur attributes rakhta hai; baaki sab text ban jata hai.
function clean(input) {
    const src = String(input || '')
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<(head|script|style|iframe|object|svg|noscript|title|template)\b[\s\S]*?<\/\1\s*>/gi, '');
    const tag = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[^\s"'<>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>`]+))?)*)\s*\/?>/g;
    let out = '', last = 0, m;
    while ((m = tag.exec(src))) {
        out += escText(src.slice(last, m.index));
        last = tag.lastIndex;
        const name = m[2].toLowerCase();
        if (!TAGS.has(name)) continue;
        if (m[1]) { out += `</${name}>`; continue; }
        let attrs = '';
        const re = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>`]+)))?/g;
        let a;
        while ((a = re.exec(m[3]))) {
            const key = a[1].toLowerCase();
            const value = a[2] ?? a[3] ?? a[4] ?? '';
            if (!ATTRS.has(key)) continue;
            if (key === 'href' || key === 'src') {
                // entity-encoded ya control characters wale scheme bhi block
                const ok = /^(https?:\/\/|\/(?!\/)|#|mailto:|tel:|[a-z0-9_.-]+(\/|\.html|$))/i.test(value.trim());
                if (!ok) continue;
            }
            attrs += ` ${key}="${value.replace(/"/g, '&quot;').replace(/</g, '&lt;')}"`;
        }
        out += `<${name}${attrs}>`;
    }
    return out + escText(src.slice(last));
}

function render(template, post) {
    const url = `${SITE}/post/${encodeURIComponent(post.slug)}`;
    const title = `${post.title || 'Notice details'} — EduNaukri`;
    const content = clean(post.content_html);
    const plain = content.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
    const desc = plain ? (plain.length > 155 ? plain.slice(0, 152).trim() + '...' : plain) : title;
    const iso = v => (v && !isNaN(new Date(v))) ? new Date(v).toISOString() : undefined;
    const ld = {
        '@context': 'https://schema.org', '@type': 'Article',
        mainEntityOfPage: url, headline: post.title, description: desc,
        image: `${SITE}/og-image.png`,
        datePublished: iso(post.created_at), dateModified: iso(post.updated_at || post.created_at),
        author: { '@type': 'Person', name: 'Deepak Livariya', url: `${SITE}/about.html` },
        publisher: { '@type': 'Organization', name: 'EduNaukri', logo: { '@type': 'ImageObject', url: `${SITE}/logo-512.png` } }
    };
    const safeLd = JSON.stringify(ld).replace(/</g, '\\u003c');

    // function replacements: content mein "$" ho to bhi sahi rahe
    const swap = (html, find, value) => html.replace(find, () => value);
    const meta = (html, attr, value) =>
        html.replace(new RegExp(`(<meta ${attr}[^>]*?content=")[^"]*(")`), (_, a, b) => a + esc(value) + b);

    let html = template;
    html = html.replace(/<head>/, '<head>\n  <base href="/">');
    html = swap(html, /<title>[\s\S]*?<\/title>/, `<title>${esc(title)}</title>`);
    html = swap(html, '<link rel="canonical" id="canonicalUrl">', `<link rel="canonical" id="canonicalUrl" href="${url}">`);
    html = meta(html, 'name="description"', desc);
    html = meta(html, 'property="og:description"', desc);
    html = meta(html, 'name="twitter:description"', desc);
    html = meta(html, 'property="og:title"', title);
    html = meta(html, 'name="twitter:title"', title);
    html = meta(html, 'property="og:url"', url);
    html = swap(html, '</head>', `<script type="application/ld+json" id="ssr-ld">${safeLd}</script>\n</head>`);
    html = html.replace(/(<section id="loading"[^>]*?)>/, '$1 hidden>');
    html = swap(html, '<div id="postContainer" hidden>', '<div id="postContainer">');
    html = swap(html, '<h1 class="notice-title" id="displayTitle"></h1>', `<h1 class="notice-title" id="displayTitle">${esc(post.title)}</h1>`);
    html = swap(html, '<div class="job-content" id="displayContent"></div>', `<div class="job-content" id="displayContent">${content}</div>`);
    return html;
}

const page = (statusCode, body, extra = {}) => ({
    statusCode,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=0, must-revalidate', ...extra },
    body
});

exports.handler = async function (event) {
    try {
        const match = String(event.path || '').match(/post\/([^/?#]+)/);
        const slug = match ? decodeURIComponent(match[1]) : '';
        const origin = process.env.URL || SITE;
        const tpl = await fetch(`${origin}/job-details.html`);
        if (!tpl.ok) throw new Error('template ' + tpl.status);
        const template = await tpl.text();

        let post = null;
        if (slug) {
            const res = await fetch(API + encodeURIComponent(slug), { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } });
            if (!res.ok) throw new Error('database ' + res.status);
            post = (await res.json())[0] || null;
        }
        if (!post) {
            // Asli 404, taaki "Soft 404" na bane
            return page(404, template.replace(/<head>/, '<head>\n  <base href="/">\n  <meta name="robots" content="noindex">'));
        }
        return page(200, render(template, post));
    } catch (error) {
        console.error(error);
        return page(503, '<!DOCTYPE html><meta charset="utf-8"><p>Page abhi load nahi ho paya. Thodi der baad try karein.</p>', { 'Retry-After': '300' });
    }
};
