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
    currentCouple = { id: 'couple-test' };
    extrasReady = true;
    currentPhotos = [{ id: 'photo-1', original_path: 'couple/photo-1.jpg', cartoon_path: null, created_at: '2026-01-02T10:00:00Z' }];
    sb.storage.from = () => ({
      createSignedUrls: async paths => ({ data: paths.map(path => ({ path, signedUrl: 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=' })), error: null }),
      upload: async (path, blob) => { window.__favoritesFile = await blob.text(); return { error: null }; }
    });
    await switchTab('real');
  });
  await page.locator('.favorite').click();
  await expect(page.locator('.favorite')).toContainText('★');
  await page.evaluate(() => switchTab('favorites'));
  await expect(page.locator('.card')).toHaveCount(1);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pk_favorite_photos')))).toContain('photo-1');
  await expect.poll(() => page.evaluate(() => typeof window.__favoritesFile)).toBe('string');
  expect(await page.evaluate(() => JSON.parse(window.__favoritesFile).favorites)).toContain('photo-1');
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

test('photo album has no stylization or chibi interface', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#tabCartoon')).toHaveCount(0);
  await expect(page.locator('#animeStyle')).toHaveCount(0);
  const result = await page.evaluate(() => ({
    runtime: typeof window.loadAnimeRuntime,
    scripts: [...document.scripts].map(script => script.src).filter(Boolean)
  }));
  expect(result.runtime).toBe('undefined');
  expect(result.scripts.filter(url => /onnxruntime|animegan/i.test(url))).toHaveLength(0);
  await page.evaluate(() => switchTab('cartoon'));
  await expect(page.locator('#tabReal')).toHaveClass(/active/);
});

test('photo upload stores one original and does not start image processing', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    document.getElementById('appScreen').classList.remove('hidden');
    currentCouple = { id: 'couple-test' };
    currentUser = { id: 'user-test' };
    window.__photoUploads = [];
    window.__photoRows = [];
    sb.storage.from = () => ({
      upload: async (path, blob, options) => {
        window.__photoUploads.push({ path, type: blob.type, options });
        return { error: null };
      },
      remove: async () => ({ error: null }),
      createSignedUrls: async paths => ({
        data: paths.map(path => ({ path, signedUrl: 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=' })),
        error: null
      })
    });
    sb.from = () => ({
      insert: async payload => { window.__photoRows.push(payload); return { error: null }; },
      select: () => ({ eq: () => ({ order: async () => ({ data: window.__photoRows.map((row, index) => ({ id: 'photo-'+index, ...row, created_at: '2026-01-01T10:00:00Z' })), error: null }) }) })
    });
  });
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 32;
    canvas.getContext('2d').fillRect(0, 0, 32, 32);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    const input = document.querySelector('#appScreen .upload-btn input[type=file]');
    const transfer = new DataTransfer();
    transfer.items.add(new File([blob], 'memory.png', { type: 'image/png' }));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(page.locator('#uploadMsg')).toContainText('Добавлено фотографий: 1');
  const result = await page.evaluate(() => ({ uploads: window.__photoUploads, rows: window.__photoRows }));
  expect(result.uploads).toHaveLength(1);
  expect(result.uploads[0].path).toContain('couple-test/orig_');
  expect(result.uploads[0].type).toBe('image/jpeg');
  expect(result.rows).toHaveLength(1);
  expect(result.rows[0].original_path).toBe(result.uploads[0].path);
  expect(result.rows[0].cartoon_path).toBeNull();
  expect(result.rows[0].cartoon_style).toBeNull();
  expect(result.rows[0].processing_status).toBe('done');
});

test('timeline entries save into shared couple data', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    currentCouple = { id: 'couple-test' };
    window.__timelineFile = null;
    sb.storage.from = () => ({
      download: async () => ({ data: null, error: { statusCode: '404', message: 'Object not found' } }),
      upload: async (path, blob, options) => {
        window.__timelineFile = { path, options, content: await blob.text() };
        return { error: null };
      }
    });
    await loadCoupleExtras();
    openExtras('timeline');
  });
  await page.locator('#extraTitle').fill('Первое путешествие');
  await page.locator('#extraText').fill('День, который хочется помнить.');
  await page.locator('#extraDate').fill('2025-08-12');
  await page.locator('#extraSaveButton').click();
  await expect(page.locator('#extrasMessage')).toContainText('Сохранено в общем альбоме');
  const saved = await page.evaluate(() => window.__timelineFile);
  expect(saved.path).toBe('couple-test/appdata.json');
  const parsed = JSON.parse(saved.content);
  expect(parsed.timeline[0].title).toBe('Первое путешествие');
  expect(parsed.timeline[0].date).toBe('2025-08-12');
});

test('music player exposes playback state and a seek control for uploaded tracks', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    musicUrl = 'https://music.example.test/track.mp3';
    saveSettings = async () => true;
    customAudio.load = () => {};
    customAudio.play = async () => { customAudio.dispatchEvent(new Event('play')); };
    await toggleMusic();
    const playing = {
      button: musicToggle.textContent,
      state: musicTrackState.textContent,
      hasSeek: !!musicProgress,
      crossorigin: customAudio.hasAttribute('crossorigin')
    };
    stopMusic();
    return { playing, stopped: musicToggle.textContent };
  });
  expect(result.playing.button).toBe('Пауза');
  expect(result.playing.state).toBe('Сейчас играет');
  expect(result.playing.hasSeek).toBe(true);
  expect(result.playing.crossorigin).toBe(false);
  expect(result.stopped).toBe('Включить музыку');
});

test('music rejects insecure external URLs before saving', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    let calls = 0;
    musicUrl = '';
    saveSettings = async () => { calls++; return true; };
    musicUrlInput = document.getElementById('musicUrl');
    musicUrlInput.value = 'http://example.test/track.mp3';
    await saveMusicUrl(musicUrlInput.value);
    return { calls, url: musicUrl, message: musicFileStatus.textContent };
  });
  expect(result.calls).toBe(0);
  expect(result.url).toBe('');
  expect(result.message).toContain('только HTTPS');
});

test('membership read failure blocks duplicate couple creation', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    currentUser = { id: 'user-test' };
    sb.from = () => ({
      select: () => ({ eq: () => ({ limit: async () => ({ data: null, error: { message: 'permission denied' } }) }) })
    });
    await loadCouple();
    return {
      blocked: coupleAccessBlocked,
      coupleVisible: !coupleScreen.classList.contains('hidden'),
      appHidden: appScreen.classList.contains('hidden'),
      message: coupleMsg.textContent
    };
  });
  expect(result.blocked).toBe(true);
  expect(result.coupleVisible).toBe(true);
  expect(result.appHidden).toBe(true);
  expect(result.message).toContain('permission denied');
});

test('mobile layout places the photo gallery before settings', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const order = await page.evaluate(() => ({
    gallery: getComputedStyle(document.querySelector('main')).order,
    settings: getComputedStyle(document.querySelector('.layout > .panel')).order
  }));
  expect(Number(order.gallery)).toBeLessThan(Number(order.settings));
});

test('upcoming special date card shows the nearest future event', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(() => {
    const d = new Date();
    d.setDate(d.getDate() + 8);
    const date = [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
    const farther = new Date(d);
    farther.setDate(farther.getDate() + 20);
    const later = [farther.getFullYear(), String(farther.getMonth()+1).padStart(2,'0'), String(farther.getDate()).padStart(2,'0')].join('-');
    coupleExtras.specialDates = [{ id:'later', title:'Более поздний день', date:later }, { id:'near', title:'Скоро важный день', date }];
    extrasLoadError = '';
    updateNextSpecialDate();
    return {
      visible: !nextDateCard.classList.contains('hidden'),
      title: nextDateTitle.textContent,
      meta: nextDateMeta.textContent
    };
  });
  expect(result.visible).toBe(true);
  expect(result.title).toBe('Скоро важный день');
  expect(result.meta).toContain('Осталось 8 дней');
});

test('timeline is displayed in date order rather than entry creation order', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    extrasReady = true;
    coupleExtras.timeline = [
      { id:'later', title:'Второе событие', text:'Позже', date:'2026-09-10' },
      { id:'earlier', title:'Первое событие', text:'Раньше', date:'2024-05-01' }
    ];
    extrasLoadError = '';
    openExtras('timeline');
  });
  const titles = await page.locator('.extra-card h3').allTextContents();
  expect(titles).toEqual(['Первое событие','Второе событие']);
});

test('favorite changes during initial shared-data loading never overwrite existing memories', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    currentCouple = { id: 'couple-test' };
    extrasReady = false;
    currentPhotos = [];
    window.__prematureWrites = 0;
    sb.storage.from = () => ({
      upload: async () => { window.__prematureWrites++; return { error: null }; },
      createSignedUrls: async () => ({ data: [], error: null })
    });
    await setFavorite('photo-during-load', true);
    return {
      writes: window.__prematureWrites,
      local: JSON.parse(localStorage.getItem('pk_favorite_photos') || '[]')
    };
  });
  expect(result.writes).toBe(0);
  expect(result.local).toContain('photo-during-load');
});

test('shared memories can be exported as a local backup after loading', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    extrasReady = true;
    extrasLoadError = '';
    coupleExtras = {
      notes: [{ id:'n1', title:'Записка', text:'Текст' }],
      capsules: [{ id:'c1', title:'Позже', text:'Послание', date:'2030-01-01' }],
      specialDates: [{ id:'d1', title:'Дата', date:'2030-02-01' }],
      timeline: [{ id:'t1', title:'Событие', text:'История', date:'2024-01-01' }],
      favorites: ['photo-1']
    };
  });
  const downloadPromise = page.waitForEvent('download');
  await page.evaluate(() => downloadMemoriesBackup());
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^PK-memories-\d{4}-\d{2}-\d{2}\.json$/);
  await expect(page.locator('#backupStatus')).toContainText('Фотографии и MP3 в этот файл не входят');
});

test('special dates can repeat yearly and accept an original past date', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    currentCouple = { id: 'couple-test' };
    extrasReady = true;
    extrasLoadError = '';
    window.__specialDateFile = null;
    sb.storage.from = () => ({
      upload: async (path, blob) => { window.__specialDateFile = await blob.text(); return { error: null }; }
    });
    openExtras('specialDates');
  });
  await expect(page.locator('#extraRepeatWrap')).toBeVisible();
  await page.locator('#extraTitle').fill('День знакомства');
  const past = await page.evaluate(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 2);
    return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
  });
  await page.locator('#extraDate').fill(past);
  await page.locator('#extraRepeatYearly').check();
  await page.locator('#extraSaveButton').click();
  await expect(page.locator('#extrasMessage')).toContainText('Сохранено в общем альбоме');
  const saved = await page.evaluate(() => JSON.parse(window.__specialDateFile));
  expect(saved.specialDates[0].repeatYearly).toBe(true);
  expect(saved.specialDates[0].date).toBe(past);
});

test('yearly special dates calculate the next occurrence when this year has passed', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(() => {
    const d = new Date();
    d.setDate(d.getDate() - 20);
    const date = [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
    coupleExtras.specialDates = [{ id:'yearly', title:'Наш день', date, repeatYearly:true }];
    extrasLoadError = '';
    updateNextSpecialDate();
    return { visible: !nextDateCard.classList.contains('hidden'), title: nextDateTitle.textContent, meta: nextDateMeta.textContent };
  });
  expect(result.visible).toBe(true);
  expect(result.title).toBe('Наш день');
  expect(result.meta).toContain('каждый год');
});

test('saving a new timeline entry preserves unknown fields in older shared data', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    currentCouple = { id: 'couple-test' };
    window.__preservedFile = null;
    const existing = {
      notes: [], capsules: [], specialDates: [],
      legacyFeature: { keep: true, label: 'old data' }
    };
    sb.storage.from = () => ({
      download: async () => ({ data: new Blob([JSON.stringify(existing)], { type:'application/json' }), error: null }),
      upload: async (path, blob) => { window.__preservedFile = await blob.text(); return { error: null }; }
    });
    await loadCoupleExtras();
    openExtras('timeline');
  });
  await page.locator('#extraTitle').fill('Новая глава');
  await page.locator('#extraText').fill('Текст события');
  await page.locator('#extraDate').fill('2025-03-15');
  await page.locator('#extraSaveButton').click();
  await expect(page.locator('#extrasMessage')).toContainText('Сохранено в общем альбоме');
  const saved = await page.evaluate(() => JSON.parse(window.__preservedFile));
  expect(saved.legacyFeature).toEqual({ keep: true, label: 'old data' });
  expect(saved.timeline[0].title).toBe('Новая глава');
});
