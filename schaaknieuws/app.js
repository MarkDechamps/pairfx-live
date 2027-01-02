// Renders posts.json (built by scripts/fetch_posts.py). Sources marked "live" in sources.json
// refuse the GitHub Action, so the browser refreshes those through rss2json.
// Feed text is untrusted: textContent only.
const RSS2JSON = 'https://api.rss2json.com/v1/api.json?rss_url=';
const PER_SOURCE = 8;
const EXCERPT_LENGTH = 200;
const PAGE_SIZE = 30;
const SEEN_KEY = 'schaaknieuws_seen';
const shortDate = new Intl.DateTimeFormat('nl-BE', { day: 'numeric', month: 'short' });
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

function liveImage(item) {
    const inText = new DOMParser().parseFromString(item.content || '', 'text/html').querySelector('img');
    const url = [item.enclosure?.link, item.thumbnail, inText?.getAttribute('src')]
        .find(candidate => candidate?.startsWith('https://')) || '';
    return url.startsWith('https://substackcdn.com/') ? url.replace('w_1456,', 'w_640,') : url;
}

// The picture of a post, or a chess piece when there is none or it fails to load.
function picture(post) {
    const link_ = link(post.url, '');
    link_.className = 'picture';
    link_.tabIndex = -1;
    link_.setAttribute('aria-hidden', 'true');
    const placeholder = () => element('span', '♞', 'placeholder');
    if (!post.image) {
        link_.append(placeholder());
        return link_;
    }
    const image = element('img');
    image.alt = '';
    image.loading = 'lazy';
    image.referrerPolicy = 'no-referrer';
    image.addEventListener('error', () => image.replaceWith(placeholder()));
    image.src = post.image;
    link_.append(image);
    return link_;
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
            excerpt: excerpt(item.description),
            image: liveImage(item)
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

const filters = { country: '', type: '' };
let limit = PAGE_SIZE;

// Links seen on earlier visits; null on a first visit, so nothing is marked then.
const seenBefore = readSeen();

function readSeen() {
    try {
        const saved = JSON.parse(localStorage.getItem(SEEN_KEY));
        return Array.isArray(saved) ? new Set(saved) : null;
    } catch {
        return null;
    }
}

function saveSeen(posts) {
    try {
        const urls = new Set([...(readSeen() || []), ...posts.map(post => post.url)]);
        localStorage.setItem(SEEN_KEY, JSON.stringify([...urls].slice(-1000)));
    } catch (error) {
        console.warn(error);
    }
}

const isNew = post => seenBefore !== null && !seenBefore.has(post.url);

// The newest three from different sources.
function pickTop(posts) {
    const top = [];
    for (const post of posts) {
        if (top.length < 3 && !top.some(other => other.source === post.source)) top.push(post);
    }
    return top;
}

function period(date) {
    if (date.toDateString() === new Date().toDateString()) return 'Vandaag';
    return Date.now() - date < 7 * 24 * 60 * 60 * 1000 ? 'Deze week' : 'Eerder';
}

function titleWithBadge(tag, post) {
    const title = element(tag);
    if (isNew(post)) title.append(element('span', 'Nieuw', 'badge'));
    title.append(link(post.url, post.title));
    return title;
}

function card(post, sources) {
    const article = element('article', '', 'card');
    const meta = `${post.source} · ${sources.get(post.source).country} · ${formatDate.format(new Date(post.date))}`;
    article.append(picture(post), element('p', meta, 'meta'), titleWithBadge('h2', post), element('p', post.excerpt, 'excerpt'));
    return article;
}

function row(post) {
    const item = element('li');
    const title = element('span');
    if (isNew(post)) title.append(element('span', 'Nieuw', 'badge'));
    title.append(link(post.url, post.title));
    const anchor = title.lastChild;
    anchor.title = post.excerpt;
    const time = element('time', shortDate.format(new Date(post.date)), 'meta');
    time.dateTime = post.date;
    item.append(picture(post), element('span', post.source, 'meta'), title, time);
    return item;
}

function render(data) {
    const sources = new Map(data.sources.map(source => [source.name, source]));
    const posts = data.posts.filter(post => {
        const source = sources.get(post.source);
        return source && (!filters.country || source.country === filters.country)
            && (!filters.type || source.type === filters.type);
    });
    const top = pickTop(posts);
    const rest = posts.filter(post => !top.includes(post));
    document.getElementById('top').replaceChildren(...top.map(post => card(post, sources)));

    const groups = [];
    let list;
    let current;
    for (const post of rest.slice(0, limit)) {
        const name = period(new Date(post.date));
        if (name !== current) {
            current = name;
            list = element('ol', '', 'rows card');
            groups.push(element('h2', name, 'group'), list);
        }
        list.append(row(post));
    }
    document.getElementById('posts').replaceChildren(...groups);
    document.getElementById('more').hidden = rest.length <= limit;

    // The sidebar follows the country filter only, so blogs stay in view.
    const blogs = data.posts.filter(post => {
        const source = sources.get(post.source);
        return source && source.type === 'blog' && !top.includes(post)
            && (!filters.country || source.country === filters.country);
    }).slice(0, 6);
    document.getElementById('blogs').replaceChildren(...blogs.map(post => {
        const item = element('li');
        item.append(link(post.url, post.title), element('div', post.source, 'meta'));
        return item;
    }));
    document.getElementById('blog-box').hidden = filters.type === 'blog';

    const unread = data.posts.filter(isNew).length;
    const box = document.getElementById('unread');
    box.hidden = unread === 0;
    box.textContent = `${unread} ${unread === 1 ? 'nieuw bericht' : 'nieuwe berichten'} sinds je laatste bezoek`;

    document.getElementById('status').hidden = posts.length > 0;
    document.getElementById('status').textContent = 'Geen berichten voor deze keuze.';
    document.getElementById('updated').textContent = `Bijgewerkt op ${formatDate.format(new Date(data.updated))}`;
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
        document.querySelectorAll('.chips button').forEach(button => button.addEventListener('click', () => {
            const group = button.parentElement;
            filters[group.dataset.filter] = button.dataset.value;
            group.querySelectorAll('button').forEach(other => other.setAttribute('aria-pressed', String(other === button)));
            limit = PAGE_SIZE;
            render(data);
        }));
        document.getElementById('more').addEventListener('click', () => {
            limit += PAGE_SIZE;
            render(data);
        });
        render(data);
        await refreshLive(data).catch(console.warn);
        saveSeen(data.posts);
    } catch (error) {
        document.getElementById('status').hidden = false;
        document.getElementById('status').textContent = 'De berichten konden niet geladen worden.';
        console.error(error);
    }
}

init();
