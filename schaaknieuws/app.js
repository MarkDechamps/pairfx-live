// Renders posts.json (built by scripts/fetch_posts.py). Sources marked "live" in sources.json
// refuse the GitHub Action, so the browser refreshes those through rss2json.
// Feed text is untrusted: textContent only.
const RSS2JSON = 'https://api.rss2json.com/v1/api.json?rss_url=';
const PER_SOURCE = 8;
const EXCERPT_LENGTH = 200;
const formatDate = new Intl.DateTimeFormat('nl-BE', { day: 'numeric', month: 'long', year: 'numeric' });

function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
}

function link(url, text) {
    const node = element('a', text);
    node.href = url;
    node.target = '_blank';
    node.rel = 'noopener noreferrer';
    return node;
}

function excerpt(markup) {
    // DOMParser documents are inert: no scripts run and no images load.
    const parsed = new DOMParser().parseFromString(markup || '', 'text/html');
    const text = parsed.body.textContent.replace(/\s+/g, ' ').trim();
    if (text.length <= EXCERPT_LENGTH) return text;
    const cut = text.slice(0, EXCERPT_LENGTH);
    return `${cut.slice(0, cut.lastIndexOf(' '))}…`;
}

async function fetchLive(source) {
    const response = await fetch(RSS2JSON + encodeURIComponent(source.feed));
    if (!response.ok) throw new Error(`${source.name}: ${response.status}`);
    const feed = await response.json();
    if (feed.status !== 'ok') throw new Error(`${source.name}: ${feed.message}`);
    return feed.items
        .filter(item => /^https?:\/\//.test(item.link) && item.title)
        .slice(0, PER_SOURCE)
        .map(item => ({
            title: excerpt(item.title),
            url: item.link,
            // rss2json gives UTC as "YYYY-MM-DD HH:MM:SS".
            date: `${item.pubDate.replace(' ', 'T')}Z`,
            source: source.name,
            excerpt: excerpt(item.description)
        }));
}

// On failure or an empty answer the posts saved in posts.json stay.
async function refreshLive(data) {
    const response = await fetch('sources.json', { cache: 'no-cache' });
    const live = (await response.json()).filter(source => source.live);
    await Promise.all(live.map(async source => {
        try {
            const posts = await fetchLive(source);
            if (!posts.length) return;
            data.posts = data.posts.filter(post => post.source !== source.name)
                .concat(posts)
                .sort((a, b) => new Date(b.date) - new Date(a.date));
            render(data);
        } catch (error) {
            console.warn(error);
        }
    }));
}

function render(data) {
    const country = document.getElementById('filter-country').value;
    const type = document.getElementById('filter-type').value;
    const sources = new Map(data.sources.map(source => [source.name, source]));
    const posts = data.posts.filter(post => {
        const source = sources.get(post.source);
        return source && (!country || source.country === country) && (!type || source.type === type);
    });

    document.getElementById('posts').replaceChildren(...posts.map(post => {
        const item = element('li');
        const title = element('h3');
        title.append(link(post.url, post.title));
        const meta = `${post.source} · ${sources.get(post.source).country} · ${formatDate.format(new Date(post.date))}`;
        item.append(element('p', meta, 'meta'), title, element('p', post.excerpt));
        return item;
    }));
    document.getElementById('status').textContent =
        `${posts.length} berichten · bijgewerkt op ${formatDate.format(new Date(data.updated))}`;
}

async function init() {
    try {
        const response = await fetch('posts.json', { cache: 'no-cache' });
        if (!response.ok) throw new Error(response.status);
        const data = await response.json();
        document.getElementById('sources').replaceChildren(...data.sources.map(source => {
            const item = element('li');
            item.append(link(source.site, source.name), ` (${source.country})`);
            return item;
        }));
        document.querySelectorAll('select').forEach(select => select.addEventListener('change', () => render(data)));
        render(data);
        await refreshLive(data).catch(console.warn);
    } catch (error) {
        document.getElementById('status').textContent = 'De berichten konden niet geladen worden.';
        console.error(error);
    }
}

init();
