// Gsm-versie: data.json ophalen en in de browser ontsleutelen. Het wachtwoord verlaat je toestel niet.
(() => {
  const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  let key = null, salt = '', open;
  const unlocked = new Promise((resolve) => (open = resolve));

  const fetchData = async () => {
    const res = await fetch(`data.json?${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error('Nog geen gegevens. Stel eerst het wachtwoord in op de pc.');
    return res.json();
  };
  const derive = async (password, box) => crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: bytes(box.salt), iterations: box.iterations },
    await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']),
    { name: 'AES-GCM', length: 256 }, false, ['decrypt'],
  );
  const decrypt = async (box, k) => JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(box.iv) }, k, bytes(box.data))));

  const store = (value) => new Promise((resolve) => {
    const req = indexedDB.open('nsw', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('k');
    req.onerror = () => resolve(null);
    req.onsuccess = () => {
      const s = req.result.transaction('k', 'readwrite').objectStore('k');
      const r = value === undefined ? s.get('key') : s.put(value, 'key');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(null);
    };
  });

  const done = () => { document.body.classList.remove('locked'); open(); };

  window.nswLoad = async () => {
    await unlocked;
    const box = await fetchData();
    if (box.salt !== salt) location.reload(); // wachtwoord gewijzigd
    return decrypt(box, key);
  };

  // Voorbeeldbeelden: een keer per bezoek ophalen.
  window.nswThumbs = async () => {
    const res = await fetch('thumbs.json', { cache: 'no-cache' });
    return res.ok ? decrypt(await res.json(), key) : {};
  };

  (async () => {
    const saved = await store();
    if (!saved) return;
    const box = await fetchData().catch(() => null);
    if (box?.salt === saved.salt) { key = saved.key; salt = saved.salt; done(); }
  })();

  document.querySelector('#lock form').onsubmit = async (e) => {
    e.preventDefault();
    const form = e.target, error = document.querySelector('#lockError');
    error.textContent = 'Even geduld…';
    try {
      const box = await fetchData();
      const k = await derive(form.password.value, box);
      await decrypt(box, k).catch(() => { throw new Error('Verkeerd wachtwoord'); });
      key = k; salt = box.salt;
      if (form.remember.checked) await store({ key, salt });
      form.reset();
      error.textContent = '';
      done();
    } catch (err) { error.textContent = err.message; }
  };
})();
