const { test, expect } = require('@playwright/test');

// The loader covers the whole page until window.onload, which waits for the
// third party scripts. When one of them never answers, the stylesheet has to
// uncover the page on its own.
for (const silent of ['umami.wadefade.fr', 'www.googletagmanager.com']) {
    test(`the home page shows up when ${silent} never answers`, async ({ page, context, baseURL }) => {
        let asked = false;
        await context.route((url) => url.origin !== new URL(baseURL).origin, async (route) => {
            if (new URL(route.request().url()).hostname === silent) {
                asked = true; // and no answer, ever
            } else {
                await route.abort();
            }
        });

        await page.goto('/', { waitUntil: 'commit' });
        const loader = page.locator('#loader');
        await expect(loader).toBeVisible();
        await expect(loader).toBeHidden({ timeout: 8_000 });

        // The page is still waiting: the loader did not leave through onload
        expect(asked).toBe(true);
        expect(await page.evaluate(() => document.readyState)).not.toBe('complete');
    });
}
