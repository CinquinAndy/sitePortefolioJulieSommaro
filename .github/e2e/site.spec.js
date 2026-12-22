const { test, expect } = require('@playwright/test');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');
const SITE = 'https://julie-sommaro.com';

// The files of the repository are the reference, as in the smoke test
const files = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' })
    .split('\0').filter(Boolean);
const pages = files.filter((file) => file.endsWith('.html'));
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const titleOf = (file) => read(file).match(/<title>([^<]*)<\/title>/)[1].trim();

const isSite = (url) => url.hostname === new URL(SITE).hostname;

// Only the container answers: the links of the pages are written with the
// production address, they are sent to the container too. Everything else
// (analytics, fonts, icons) is blocked, so that a third party cannot turn the
// CI red.
async function onlyTheContainer(context, baseURL) {
    await context.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.origin === new URL(baseURL).origin) {
            await route.continue();
        } else if (isSite(url)) {
            await route.fulfill({
                response: await route.fetch({ url: new URL(url.pathname + url.search, baseURL).href }),
            });
        } else {
            await route.abort();
        }
    });
}

// Everything the page itself gets wrong: script errors, console errors, and
// missing files. An error coming from a blocked third party is left out.
function collectErrors(page, baseURL) {
    const ours = (address) => {
        if (!URL.canParse(address)) return true;
        const url = new URL(address);
        return url.origin === new URL(baseURL).origin || isSite(url);
    };
    const errors = [];
    page.on('pageerror', (error) => errors.push(`script: ${error.message}`));
    page.on('console', (message) => {
        if (message.type() === 'error' && ours(message.location().url)) {
            errors.push(`console: ${message.text()} (${message.location().url})`);
        }
    });
    page.on('response', (response) => {
        if (response.status() >= 400 && ours(response.url())) {
            errors.push(`status ${response.status()}: ${response.url()}`);
        }
    });
    return errors;
}

// The loader is removed by window.onload, after the scripts of the home and
// projects pages have picked the desktop or the phone images. Once it is gone
// and no image is pending, the page is in its final state.
async function expectPageReady(page) {
    await expect(page.locator('#loader')).toHaveCSS('display', 'none');
    await expect.poll(
        () => page.evaluate(() => [...document.images].filter((image) => !image.complete).map((image) => image.src)),
        { message: 'images still loading' },
    ).toEqual([]);
    const broken = await page.evaluate(
        () => [...document.images].filter((image) => image.naturalWidth === 0).map((image) => image.src),
    );
    expect(broken, 'images that do not display').toEqual([]);
}

test('the repository has its pages', () => {
    expect(pages.length).toBeGreaterThanOrEqual(20);
});

for (const file of pages) {
    const address = file === 'index.html' ? '/' : `/${file.replace(/\.html$/, '')}`;

    test(`page ${address}`, async ({ page, context, baseURL, isMobile }) => {
        await onlyTheContainer(context, baseURL);
        const errors = collectErrors(page, baseURL);

        const response = await page.goto(address);
        expect(response.status()).toBe(200);
        await expect(page).toHaveTitle(titleOf(file));
        await expectPageReady(page);

        if (file === 'index.html') {
            await expect(page.locator('#backgroundAccueil')).toHaveAttribute(
                'src', isMobile ? 'images/backgroundPhone.jpg' : 'images/backgroundDesktop.jpg',
            );
        }
        expect(errors).toEqual([]);
    });
}

test.describe('once is enough', () => {
    test.skip(({ isMobile }) => isMobile, 'same result on every screen size');

    // An unknown address answers 200 with the home page: only the files of the
    // repository can tell a dead link.
    test('links and anchors lead somewhere', () => {
        const dead = [];
        let checked = 0;
        for (const file of pages) {
            for (const [, , href] of read(file).matchAll(/\shref\s*=\s*(["'])(.*?)\1/gs)) {
                const url = new URL(href.trim(), `${SITE}/${file}`);
                if (!isSite(url)) continue;
                checked += 1;
                const wanted = decodeURIComponent(url.pathname).slice(1) || 'index.html';
                const target = [wanted, `${wanted}.html`].find((name) => files.includes(name));
                const anchor = decodeURIComponent(url.hash).slice(1);
                if (!target) {
                    dead.push(`${file}: ${href} matches no file`);
                } else if (anchor && !read(target).includes(` id="${anchor}"`)) {
                    dead.push(`${file}: ${href}, no #${anchor} in ${target}`);
                }
            }
        }
        expect(dead).toEqual([]);
        expect(checked).toBeGreaterThanOrEqual(150);
    });

    test('from the home page to a gallery, then to the English home page', async ({ page, context, baseURL }) => {
        await onlyTheContainer(context, baseURL);
        const errors = collectErrors(page, baseURL);
        const nav = page.getByRole('navigation');

        await page.goto('/');
        await expectPageReady(page);

        await nav.getByRole('link', { name: 'Mes projets' }).click();
        await expect(page).toHaveURL(`${SITE}/mesProjets`);
        await expect(page).toHaveTitle(titleOf('mesProjets.html'));
        await expectPageReady(page);

        await page.locator(`a[href="${SITE}/shootingUnite"]`, { hasText: 'Voir la galerie du projet' }).click();
        await expect(page).toHaveURL(`${SITE}/shootingUnite`);
        await expect(page).toHaveTitle(titleOf('shootingUnite.html'));
        await expectPageReady(page);

        await nav.getByRole('link', { name: 'Logo Julie Sommaro' }).click();
        await expect(page).toHaveURL(`${SITE}/`);
        await expect(page).toHaveTitle(titleOf('index.html'));
        await expectPageReady(page);

        await nav.getByRole('link', { name: 'English WebSite' }).click();
        await expect(page).toHaveURL(`${SITE}/EN/indexEn`);
        await expect(page).toHaveTitle(titleOf('EN/indexEn.html'));
        // Both home pages have the same title
        await expect(page.locator('html')).toHaveAttribute('lang', 'en');
        await expectPageReady(page);

        expect(errors).toEqual([]);
    });
});
