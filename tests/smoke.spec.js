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
  await page.evaluate(() => document.getElementById('appScreen').classList.remove('hidden'));
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth
  }));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport);
});


test('favorites can be added and appear in their own album', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    document.getElementById('appScreen').classList.remove('hidden');
    currentPhotos = [{ id: 'photo-1', original_path: 'couple/photo-1.jpg', cartoon_path: null, created_at: '2026-01-02T10:00:00Z' }];
    sb.storage.from = () => ({
      createSignedUrls: async paths => ({ data: paths.map(path => ({ path, signedUrl: 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=' })), error: null })
    });
    await switchTab('real');
  });
  await page.locator('.favorite').click();
  await expect(page.locator('.favorite')).toContainText('★');
  await page.evaluate(() => switchTab('favorites'));
  await expect(page.locator('.card')).toHaveCount(1);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pk_favorite_photos')))).toContain('photo-1');
});

test('photo history is sorted oldest first', async ({ page }) => {
  await page.goto('/');
  const dates = await page.evaluate(async () => {
    document.getElementById('appScreen').classList.remove('hidden');
    currentPhotos = [
      { id: 'newer', original_path: 'couple/newer.jpg', created_at: '2026-06-02T10:00:00Z' },
      { id: 'older', original_path: 'couple/older.jpg', created_at: '2025-01-03T10:00:00Z' }
    ];
    sb.storage.from = () => ({
      createSignedUrls: async paths => ({ data: paths.map(path => ({ path, signedUrl: 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=' })), error: null })
    });
    await switchTab('history');
    return [...document.querySelectorAll('.photo-date')].map(node => node.textContent);
  });
  expect(dates).toEqual(['3 января 2025 г.', '2 июня 2026 г.']);
});


test('upload keeps the original and stores a separate AnimeGANv2 result', async ({ page }) => {
  const uploaded = [];
  const updated = [];
  await page.route('https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/ort.min.js', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: `window.ort = {
        env: { wasm: {} },
        Tensor: class Tensor { constructor(type, data, dims) { this.type = type; this.data = data; this.dims = dims; } },
        InferenceSession: { create: async () => ({
          inputNames: ['input.1'],
          outputNames: ['940'],
          run: async () => ({ '940': { data: new Float32Array(512 * 512 * 3) } })
        }) }
      };`
    })
  );
  await page.route('https://cdn.jsdelivr.net/gh/josephrocca/anime-gan-v2-web@c46f6b02f5e4c3941fae5aca4473a1b58e807f90/anime-gan-v2.onnx', route =>
    route.fulfill({ status: 200, body: Buffer.from('mock-model') })
  );
  await page.goto('/');
  await page.evaluate(() => {
    document.getElementById('appScreen').classList.remove('hidden');
    currentCouple = { id: 'couple-test' };
    currentUser = { id: 'user-test' };
    let savedPhoto = null;
    window.__uploaded = [];
    window.__updated = [];
    sb.storage.from = () => ({
      upload: async path => { window.__uploaded.push(path); return { error: null }; },
      remove: async () => ({ error: null }),
      createSignedUrls: async paths => ({ data: paths.map(path => ({ path, signedUrl: 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=' })), error: null })
    });
    sb.from = () => ({
      insert: payload => {
        savedPhoto = { id: 'photo-test', ...payload };
        return { select: () => ({ single: async () => ({ data: savedPhoto, error: null }) }) };
      },
      update: patch => ({
        eq: async () => {
          window.__updated.push(patch);
          savedPhoto = { ...savedPhoto, ...patch };
          return { error: null };
        }
      }),
      select: () => ({
        eq: () => ({
          order: async () => ({ data: savedPhoto ? [savedPhoto] : [], error: null })
        })
      })
    });
  });
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const context = canvas.getContext('2d');
    context.fillStyle = '#d7a58d';
    context.fillRect(0, 0, 64, 64);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    const input = document.querySelector('#appScreen .upload-btn input[type=file]');
    const transfer = new DataTransfer();
    transfer.items.add(new File([blob], 'tiny.png', { type: 'image/png' }));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(page.locator('#uploadMsg')).toContainText('аниме-версии созданы', { timeout: 30000 });
  const result = await page.evaluate(() => ({ photos: currentPhotos, status: uploadMsg.textContent, uploaded: window.__uploaded, updated: window.__updated }));
  expect(result.uploaded).toHaveLength(2);
  expect(result.uploaded[0]).toContain('/orig_');
  expect(result.uploaded[1]).toContain('/anime_photo-test.jpg');
  expect(result.updated).toContainEqual({ cartoon_path: 'couple-test/anime_photo-test.jpg', cartoon_style: 'animeganv2', processing_status: 'done' });
  expect(result.photos[0].original_path).toContain('/orig_');
  expect(result.photos[0].cartoon_path).toContain('/anime_photo-test.jpg');
});


test('real AnimeGANv2 ONNX model loads and runs in browser WASM', async ({ page }) => {
  test.setTimeout(120000);
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const ort = await loadAnimeRuntime();
    const session = await getAnimeSession();
    const plane = 512 * 512;
    const input = new Float32Array(plane * 3);
    const feeds = {};
    feeds[session.inputNames[0]] = new ort.Tensor('float32', input, [1, 3, 512, 512]);
    const output = await session.run(feeds);
    const values = output[session.outputNames[0]]?.data;
    return {
      inputName: session.inputNames[0],
      outputName: session.outputNames[0],
      outputLength: values?.length || 0,
      finite: Boolean(values && values.length && Number.isFinite(values[0]))
    };
  });
  expect(result.inputName).toBe('input.1');
  expect(result.outputLength).toBe(512 * 512 * 3);
  expect(result.finite).toBe(true);
});


test('all additional AnimeGANv2 styles load and run in browser WASM', async ({ page }) => {
  test.setTimeout(180000);
  await page.goto('/');
  const results = await page.evaluate(async () => {
    const ort = await loadAnimeRuntime();
    const plane = 512 * 512;
    const input = new Float32Array(plane * 3);
    const output = [];
    for (const style of ['hayao', 'shinkai', 'paprika']) {
      const session = await getAnimeSession(style);
      const feeds = {};
      feeds[session.inputNames[0]] = new ort.Tensor('float32', input, [1, 512, 512, 3]);
      const result = await session.run(feeds);
      const values = result[session.outputNames[0]]?.data;
      output.push({
        style,
        outputLength: values?.length || 0,
        finite: Boolean(values && values.length && Number.isFinite(values[0]))
      });
    }
    return output;
  });
  expect(results.map(item => item.style)).toEqual(['hayao', 'shinkai', 'paprika']);
  for (const result of results) {
    expect(result.outputLength).toBe(512 * 512 * 3);
    expect(result.finite).toBe(true);
  }
});

test('AI style selection persists after reload', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => document.getElementById('appScreen').classList.remove('hidden'));
  await page.locator('#animeStyle').selectOption('shinkai');
  await page.reload();
  await expect(page.locator('#animeStyle')).toHaveValue('shinkai');
  await expect(page.locator('#animeStyleInfo')).toContainText('Романтичное яркое аниме');
});

test('postcard creator renders a photo and exports a designed canvas', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    document.getElementById('appScreen').classList.remove('hidden');
    currentPhotos = [{
      id: 'postcard-photo',
      original_path: 'couple/postcard.jpg',
      created_at: '2026-04-12T10:00:00Z'
    }];
    sb.storage.from = () => ({
      createSignedUrl: async () => ({
        data: { signedUrl: 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=' },
        error: null
      })
    });
    await openPostcard();
  });
  await expect(page.locator('#postcardMessageStatus')).toContainText('Предпросмотр готов');
  await expect(page.locator('#downloadPostcardButton')).toBeEnabled();
  const canvas = await page.locator('#postcardCanvas').evaluate(node => ({
    width: node.width,
    height: node.height,
    data: node.toDataURL('image/jpeg')
  }));
  expect(canvas.width).toBe(1000);
  expect(canvas.height).toBe(1400);
  expect(canvas.data.startsWith('data:image/jpeg;base64,')).toBe(true);
  await page.locator('#postcardTitle').fill('Наш день');
  await expect(page.locator('#postcardMessageStatus')).toContainText('Предпросмотр готов');
});

test('shared notes save to the private couple storage file', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    currentCouple = { id: 'couple-test' };
    window.__savedExtras = null;
    sb.storage.from = () => ({
      download: async () => ({ data: null, error: { statusCode: '404', message: 'Object not found' } }),
      upload: async (path, blob, options) => {
        window.__savedExtras = { path, options, content: await blob.text() };
        return { error: null };
      }
    });
    await loadCoupleExtras();
    openExtras('notes');
  });
  await page.locator('#extraTitle').fill('Для нас');
  await page.locator('#extraText').fill('Спасибо за этот день.');
  await page.locator('#extraSaveButton').click();
  await expect(page.locator('#extrasMessage')).toContainText('Сохранено в общем альбоме');
  const saved = await page.evaluate(() => window.__savedExtras);
  expect(saved.path).toBe('couple-test/appdata.json');
  expect(saved.options.upsert).toBe(true);
  expect(JSON.parse(saved.content).notes[0].text).toBe('Спасибо за этот день.');
});

test('time capsule message stays closed in the interface until its date', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    currentCouple = { id: 'couple-test' };
    window.__savedExtras = null;
    sb.storage.from = () => ({
      download: async () => ({ data: null, error: { statusCode: '404', message: 'Object not found' } }),
      upload: async (path, blob) => {
        window.__savedExtras = await blob.text();
        return { error: null };
      }
    });
    await loadCoupleExtras();
    openExtras('capsules');
  });
  await page.locator('#extraTitle').fill('На будущее');
  await page.locator('#extraText').fill('Открой это позже.');
  const future = await page.evaluate(() => {
    const d = new Date();
    d.setDate(d.getDate() + 10);
    return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
  });
  await page.locator('#extraDate').fill(future);
  await page.locator('#extraSaveButton').click();
  await expect(page.locator('.extra-card p')).toContainText('пока запечатано');
  const saved = await page.evaluate(() => JSON.parse(window.__savedExtras));
  expect(saved.capsules[0].text).toBe('Открой это позже.');
});


test('photos with failed processing show a retry action', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    document.getElementById('appScreen').classList.remove('hidden');
    currentPhotos = [{ id: 'failed-photo', original_path: 'couple/original.jpg', cartoon_path: null, processing_status: 'failed', created_at: '2026-03-01T10:00:00Z' }];
    sb.storage.from = () => ({
      createSignedUrls: async paths => ({ data: paths.map(path => ({ path, signedUrl: 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=' })), error: null })
    });
    await switchTab('real');
  });
  await expect(page.locator('.retry-style')).toContainText('Повторить стилизацию');
});


test('personal MP3 uploads into private couple storage and updates settings', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    currentCouple = { id: 'couple-test' };
    window.__musicUpload = null;
    window.__musicSettings = null;
    sb.storage.from = () => ({
      upload: async (path, file, options) => {
        window.__musicUpload = { path, type: file.type, options };
        return { error: null };
      },
      remove: async () => ({ error: null })
    });
    sb.from = () => ({
      select: () => ({ eq: () => ({ limit: async () => ({ data: [{ id: 'settings-test' }], error: null }) }) }),
      update: patch => ({ eq: async () => { window.__musicSettings = patch; return { error: null }; } })
    });
    const file = new File([new Uint8Array([1,2,3])], 'our-song.mp3', { type: 'audio/mpeg' });
    await handleMusicUpload({ target: { files: [file], value: 'selected' } });
  });
  const result = await page.evaluate(() => ({
    upload: window.__musicUpload,
    settings: window.__musicSettings,
    musicUrl,
    status: musicFileStatus.textContent
  }));
  expect(result.upload.path).toContain('couple-test/music/');
  expect(result.upload.path).toMatch(/\.mp3$/);
  expect(result.upload.type).toBe('audio/mpeg');
  expect(result.upload.options.upsert).toBe(false);
  expect(result.settings.music_url).toBe(result.musicUrl);
  expect(result.musicUrl).toContain('storage://couple-test/music/');
  expect(result.status).toContain('our-song.mp3');
});

test('all four AI styles complete the full photo-to-JPEG pipeline', async ({ page }) => {
  test.setTimeout(240000);
  await page.goto('/');
  const results = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 96;
    canvas.height = 72;
    const context = canvas.getContext('2d');
    const gradient = context.createLinearGradient(0, 0, 96, 72);
    gradient.addColorStop(0, '#d7a58d');
    gradient.addColorStop(1, '#456b83');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 96, 72);
    context.fillStyle = '#f2d6c2';
    context.beginPath();
    context.arc(48, 36, 18, 0, Math.PI * 2);
    context.fill();
    const source = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    const file = new File([source], 'test-photo.png', { type: 'image/png' });
    const output = [];
    for (const style of ['portrait', 'hayao', 'shinkai', 'paprika']) {
      const blob = await createAnimeBlob(file, style);
      output.push({
        style,
        type: blob.type,
        size: blob.size,
        width: await (async () => { const bitmap = await createImageBitmap(blob); const width = bitmap.width; bitmap.close?.(); return width; })()
      });
    }
    return output;
  });
  expect(results.map(item => item.style)).toEqual(['portrait', 'hayao', 'shinkai', 'paprika']);
  for (const result of results) {
    expect(result.type).toBe('image/jpeg');
    expect(result.size).toBeGreaterThan(1000);
    expect(result.width).toBeGreaterThan(0);
  }
});

test('AI runtime can recover after a temporary CDN failure', async ({ page }) => {
  let attempts = 0;
  await page.route('https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/ort.min.js', async route => {
    attempts++;
    if (attempts === 1) return route.abort();
    return route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: 'window.ort = { env: { wasm: {} } };'
    });
  });
  await page.goto('/');
  const recovered = await page.evaluate(async () => {
    try { await loadAnimeRuntime(); } catch (_) {}
    const runtime = await loadAnimeRuntime();
    return Boolean(runtime && window.ort);
  });
  expect(recovered).toBe(true);
  expect(attempts).toBe(2);
});

test('a photo left pending by a closed tab can resume styling', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    document.getElementById('appScreen').classList.remove('hidden');
    currentPhotos = [{
      id: 'pending-photo',
      original_path: 'couple/pending.jpg',
      cartoon_path: null,
      cartoon_style: 'animeganv2',
      processing_status: 'pending',
      created_at: '2026-03-01T10:00:00Z'
    }];
    sb.storage.from = () => ({
      createSignedUrls: async paths => ({ data: paths.map(path => ({ path, signedUrl: 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=' })), error: null })
    });
    await switchTab('real');
  });
  await expect(page.locator('.retry-style')).toContainText('Продолжить стилизацию');
});

test('photo row deletion failure does not remove original files', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    currentCouple = { id: 'couple-test' };
    window.__storageRemoveCalls = 0;
    sb.from = () => ({
      delete: () => ({ eq: async () => ({ error: { message: 'database unavailable' } }) })
    });
    sb.storage.from = () => ({
      remove: async () => { window.__storageRemoveCalls++; return { error: null }; }
    });
  });
  await page.once('dialog', dialog => dialog.accept());
  await page.evaluate(() => deletePhoto('photo-1', 'couple-test/original.jpg', 'couple-test/anime.jpg'));
  const result = await page.evaluate(() => ({ calls: window.__storageRemoveCalls, message: uploadMsg.textContent }));
  expect(result.calls).toBe(0);
  expect(result.message).toContain('Не удалось удалить запись фотографии');
});

test('double-clicking save on shared notes creates only one record', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    currentCouple = { id: 'couple-test' };
    window.__extrasUploadCalls = 0;
    sb.storage.from = () => ({
      download: async () => ({ data: null, error: { statusCode: '404', message: 'Object not found' } }),
      upload: async () => {
        window.__extrasUploadCalls++;
        await new Promise(resolve => setTimeout(resolve, 120));
        return { error: null };
      }
    });
    await loadCoupleExtras();
    openExtras('notes');
  });
  await page.locator('#extraTitle').fill('Одно послание');
  await page.locator('#extraText').fill('Только одна запись.');
  await page.evaluate(() => Promise.all([saveExtra(), saveExtra()]));
  const result = await page.evaluate(() => ({ uploads: window.__extrasUploadCalls, count: coupleExtras.notes.length }));
  expect(result.uploads).toBe(1);
  expect(result.count).toBe(1);
});

test('photo resizing releases its temporary object URL', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const original = URL.revokeObjectURL.bind(URL);
    let revoked = 0;
    URL.revokeObjectURL = value => { revoked++; return original(value); };
    const file = new File([new Uint8Array([137,80,78,71])], 'invalid.png', { type: 'image/png' });
    try { await resizeToJpeg(file); } catch (_) {}
    URL.revokeObjectURL = original;
    return revoked;
  });
  expect(result).toBe(1);
});

test('failed MP3 settings save keeps the previous track and removes the new upload', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    currentCouple = { id: 'couple-test' };
    musicUrl = 'storage://couple-test/music/previous.mp3';
    window.__removedMusic = [];
    sb.storage.from = () => ({
      upload: async () => ({ error: null }),
      remove: async paths => { window.__removedMusic.push(...paths); return { error: null }; }
    });
    sb.from = () => ({
      select: () => ({ eq: () => ({ limit: async () => ({ data: [{ id: 'settings-test' }], error: null }) }) }),
      update: () => ({ eq: async () => ({ error: { message: 'write denied' } }) })
    });
    const file = new File([new Uint8Array([1,2,3])], 'new-song.mp3', { type: 'audio/mpeg' });
    await handleMusicUpload({ target: { files: [file], value: 'selected' } });
  });
  const result = await page.evaluate(() => ({
    url: musicUrl,
    removed: window.__removedMusic,
    status: musicFileStatus.textContent
  }));
  expect(result.url).toBe('storage://couple-test/music/previous.mp3');
  expect(result.removed).toHaveLength(1);
  expect(result.removed[0]).toContain('/music/');
  expect(result.status.toLowerCase()).toContain('старый трек оставлен');
});

test('in-progress photo styling displays a non-clickable progress state', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    document.getElementById('appScreen').classList.remove('hidden');
    currentPhotos = [{
      id: 'working-photo',
      original_path: 'couple/working.jpg',
      cartoon_path: null,
      processing_status: 'pending'
    }];
    retryingPhotoIds.add('working-photo');
    sb.storage.from = () => ({
      createSignedUrls: async paths => ({ data: paths.map(path => ({ path, signedUrl: 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=' })), error: null })
    });
    await switchTab('real');
  });
  await expect(page.locator('.photo-processing-status')).toContainText('Создаём стилизацию');
  await expect(page.locator('.retry-style')).toHaveCount(0);
});


test('Supabase connection check verifies access and removes its temporary storage file', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    currentUser = { id: 'user-test' };
    currentCouple = { id: 'couple-test' };
    window.__diagnosticUpload = null;
    window.__diagnosticRemoved = false;
    sb.auth.getUser = async () => ({ data: { user: { id: 'user-test' } }, error: null });
    sb.from = table => ({
      select() { return this; },
      eq() { return this; },
      limit: async () => ({ data: [], error: null }),
      maybeSingle: async () => ({ data: table === 'couple_members' ? { couple_id: 'couple-test' } : { id: 'couple-test' }, error: null })
    });
    sb.storage.from = () => ({
      list: async () => ({ data: [], error: null }),
      createSignedUrl: async () => ({ data: { signedUrl: 'https://example.test/signed' }, error: null }),
      upload: async (path, blob) => { window.__diagnosticUpload = path; return { error: null }; },
      remove: async paths => { window.__diagnosticRemoved = paths[0] === window.__diagnosticUpload; return { error: null }; },
      download: async () => ({ data: new Blob([JSON.stringify({ notes: [], capsules: [], specialDates: [] })]), error: null })
    });
    await runSupabaseCheck();
  });
  const result = await page.locator('#supabaseCheckResult').textContent();
  expect(result).toContain('Все доступные проверки Supabase пройдены');
  expect(result).toContain('Запись и удаление в Storage');
  expect(await page.evaluate(() => window.__diagnosticUpload)).toContain('pk-connection-check-');
  expect(await page.evaluate(() => window.__diagnosticRemoved)).toBe(true);
  await expect(page.locator('#supabaseCheckButton')).toBeEnabled();
});

test('Supabase connection check reports denied storage access without touching album data', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    currentUser = { id: 'user-test' };
    currentCouple = { id: 'couple-test' };
    window.__diagnosticWrites = 0;
    sb.auth.getUser = async () => ({ data: { user: { id: 'user-test' } }, error: null });
    sb.from = table => ({
      select() { return this; },
      eq() { return this; },
      limit: async () => ({ data: [], error: null }),
      maybeSingle: async () => ({ data: table === 'couple_members' ? { couple_id: 'couple-test' } : { id: 'couple-test' }, error: null })
    });
    sb.storage.from = () => ({
      list: async () => ({ data: null, error: { message: 'row level security denied' } }),
      upload: async () => { window.__diagnosticWrites++; return { error: null }; },
      remove: async () => ({ error: null })
    });
    await runSupabaseCheck();
  });
  const result = await page.locator('#supabaseCheckResult').textContent();
  expect(result).toContain('Просмотр закрытого хранилища');
  expect(result).toContain('row level security denied');
  expect(await page.evaluate(() => window.__diagnosticWrites)).toBe(0);
  await expect(page.locator('#supabaseCheckButton')).toBeEnabled();
});

test('shared memories cannot be overwritten when the initial download fails', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    currentCouple = { id: 'couple-test' };
    window.__extraUploads = 0;
    sb.storage.from = () => ({
      download: async () => ({ data: null, error: { statusCode: '503', message: 'Temporary storage outage' } }),
      upload: async () => { window.__extraUploads++; return { error: null }; }
    });
    try { await loadCoupleExtras(); } catch (error) { extrasLoadError = error.message; }
    openExtras('notes');
  });
  await expect(page.locator('#extrasRetryButton')).toBeVisible();
  await expect(page.locator('#extraSaveButton')).toBeDisabled();
  await page.locator('#extraTitle').fill('Новая запись');
  await page.locator('#extraText').fill('Не перезаписывай старые данные.');
  await page.evaluate(() => saveExtra());
  expect(await page.evaluate(() => window.__extraUploads)).toBe(0);
});

test('retrying a failed memories download restores old records before saving', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    currentCouple = { id: 'couple-test' };
    window.__downloadAttempts = 0;
    window.__savedExtraDocument = null;
    sb.storage.from = () => ({
      download: async () => {
        window.__downloadAttempts++;
        if (window.__downloadAttempts === 1) {
          return { data: null, error: { statusCode: '503', message: 'Temporary storage outage' } };
        }
        return {
          data: new Blob([JSON.stringify({
            notes: [{ id: 'old-note', title: 'Старая запись', text: 'Она должна сохраниться.' }],
            capsules: [],
            specialDates: []
          })], { type: 'application/json' }),
          error: null
        };
      },
      upload: async (path, blob) => {
        window.__savedExtraDocument = JSON.parse(await blob.text());
        return { error: null };
      }
    });
    try { await loadCoupleExtras(); } catch (error) { extrasLoadError = error.message; }
    openExtras('notes');
  });
  await page.locator('#extrasRetryButton').click();
  await expect(page.locator('#extrasRetryButton')).toBeHidden();
  await expect(page.locator('#extraSaveButton')).toBeEnabled();
  await expect(page.locator('.extra-card')).toContainText('Старая запись');
  await page.locator('#extraTitle').fill('Новая запись');
  await page.locator('#extraText').fill('Новая заметка.');
  await page.locator('#extraSaveButton').click();
  await expect(page.locator('#extrasMessage')).toContainText('Сохранено в общем альбоме');
  const saved = await page.evaluate(() => window.__savedExtraDocument);
  expect(saved.notes).toHaveLength(2);
  expect(saved.notes.some(item => item.id === 'old-note')).toBe(true);
  expect(saved.notes.some(item => item.title === 'Новая запись')).toBe(true);
});

