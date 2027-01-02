// The menu bar shared by every page. Load it with a plain <script> at the top of <body>.
(function () {
    const script = document.currentScript;
    const root = new URL('../', script.src);
    const pages = [
        ['', 'PairFX'],
        ['opening-selector/', 'Opening Selector'],
        ['chess-classroom/', 'Chess Classroom'],
        ['opening-tree/', 'Opening Tree'],
        ['opening-trainer/', 'Opening Trainer'],
        ['pgncleaner/', 'PGN Cleaner'],
        ['schaaknieuws/', 'Schaaknieuws']
    ];
    const here = location.pathname.replace(/index\.html$/, '');

    const bar = document.createElement('nav');
    bar.className = 'site-bar';
    bar.setAttribute('aria-label', 'Apps');

    const mascot = document.createElement('a');
    mascot.className = 'site-mascot';
    mascot.href = 'https://myvcc.be/';
    mascot.title = 'Naar myvcc.be';
    const image = document.createElement('img');
    image.src = new URL('shared/king.svg', root).href;
    image.alt = 'Myvcc Academie';
    mascot.append(image);
    bar.append(mascot);

    for (const [folder, label] of pages) {
        const url = new URL(folder + 'index.html', root);
        const link = document.createElement('a');
        link.href = url.href;
        link.textContent = label;
        if (url.pathname.replace(/index\.html$/, '') === here) link.setAttribute('aria-current', 'page');
        bar.append(link);
    }
    script.after(bar);
})();
