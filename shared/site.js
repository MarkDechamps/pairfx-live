// The menu bar shared by every page. Load it with a plain <script> at the top of <body>.
(function () {
    const script = document.currentScript;
    const root = new URL('../', script.src);
    const pages = [
        ['', 'PairFX', 'Organiseer een schaaktoernooi: voeg spelers toe, laat automatisch paringen maken en volg het klassement.'],
        ['opening-selector/', 'Opening Selector', 'Weet je niet welke opening je moet spelen? Beantwoord een paar vragen en krijg openingen die bij je passen.'],
        ['chess-classroom/', 'Chess Classroom', 'Voor lesgevers: toon partijen op een projector terwijl je zelf op je eigen scherm de les stuurt.'],
        ['opening-tree/', 'Opening Tree', 'Bereid je voor op een tegenstander: zie welke openingen die speelt, op basis van de partijen op Lichess of Chess.com.'],
        ['opening-trainer/', 'Opening Trainer', 'Leer je eigen openingen uit het hoofd: laad je PGN-bestanden en oefen de zetten tot je ze kent.'],
        ['pgncleaner/', 'PGN Cleaner', "Haal schaaksite-specifieke annotaties (pijltjes, diagrammen etc.) uit PGN's en converteer ze van de ene site naar de andere."],
        ['schaaknieuws/', 'Schaaknieuws', 'Lees de nieuwste Nederlandstalige schaakberichten uit België en Nederland op één plek.']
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
    image.alt = '';
    const name = document.createElement('span');
    name.textContent = 'Myvcc Tools';
    mascot.append(image, name);
    bar.append(mascot);

    for (const [folder, label, help] of pages) {
        const url = new URL(folder + 'index.html', root);
        const link = document.createElement('a');
        link.href = url.href;
        link.textContent = label;
        link.dataset.tip = help; // shown by site.css on hover and keyboard focus
        link.setAttribute('aria-description', help);
        const place = () => {
            const box = link.getBoundingClientRect();
            const centre = box.left + box.width / 2;
            const half = 150; // a bit over half the tooltip's maximum width
            link.classList.toggle('tip-left', centre < half);
            link.classList.toggle('tip-right', centre > document.documentElement.clientWidth - half);
        };
        link.addEventListener('pointerenter', place);
        link.addEventListener('focus', place);
        if (url.pathname.replace(/index\.html$/, '') === here) link.setAttribute('aria-current', 'page');
        bar.append(link);
    }
    script.after(bar);
})();
