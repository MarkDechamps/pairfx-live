// Renders posts.json (built by scripts/fetch_posts.py). Feed text is untrusted: textContent only.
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
    } catch (error) {
        document.getElementById('status').textContent = 'De berichten konden niet geladen worden.';
        console.error(error);
    }
}

init();
