const { test, expect } = require('@playwright/test');

test.beforeEach(async ({ page }) => {
  await page.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: `window.supabase = {
        createClient: () => ({
          auth: {
            getSession: async () => ({ data: { session: null }, error: null }),
            onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
            signInWithPassword: async () => ({ error: null }),
            signUp: async () => ({ error: null }),
            signOut: async () => ({ error: null })
          },
          from: () => { throw new Error('Unexpected database access in unauthenticated smoke test'); },
          storage: { from: () => { throw new Error('Unexpected storage access in unauthenticated smoke test'); } },
          rpc: async () => ({ error: null })
        })
      };`
    })
  );
});

test('authentication screen loads without JavaScript errors', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page).toHaveTitle(/PK — Our Little Album/);
  await expect(page.locator('#authScreen')).toBeVisible();
  await expect(page.locator('#coupleScreen')).toBeHidden();
  await expect(page.locator('#appScreen')).toBeHidden();
  expect(errors).toEqual([]);
});

test('all five themes can be selected', async ({ page }) => {
  await page.goto('/');
  for (const theme of ['warm', 'rosewood', 'midnight', 'sage', 'lavender']) {
    await page.evaluate(value => setTheme(value, false), theme);
    await expect(page.locator('body')).toHaveAttribute('data-theme', theme);
  }
});

test('cartoon album shows a proper empty state when no stylized photos exist', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    document.getElementById('appScreen').classList.remove('hidden');
    currentPhotos = [];
    switchTab('cartoon');
    await renderGallery();
  });
  await expect(page.locator('#tabCartoon')).toHaveClass(/active/);
  await expect(page.locator('#emptyMsg')).toBeVisible();
  await expect(page.locator('#emptyMsg')).toContainText('стилизованных фотографий');
});

test('mobile layout does not overflow horizontally', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth
  }));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport);
});
