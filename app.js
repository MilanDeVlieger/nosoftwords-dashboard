const $ = (s) => document.querySelector(s);
const PLATFORMS = [['youtube', 'YouTube', 'YT'], ['tiktok', 'TikTok', 'TT'], ['instagram', 'Instagram', 'IG']];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (n) => (n == null ? '–' : Intl.NumberFormat('nl-BE', { notation: n >= 10000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(n));
const fmt = (d, o) => new Intl.DateTimeFormat('nl-BE', { timeZone: 'Europe/Brussels', ...o }).format(new Date(d));
const time = (d) => fmt(d, { hour: '2-digit', minute: '2-digit' });
const day = (d) => fmt(d, { weekday: 'short', day: 'numeric', month: 'short' });
const sum = (list, key) => list.reduce((a, x) => a + (x[key] || 0), 0);
let S, range = 'next';

async function api(path, body, raw) {
  const res = await fetch(path, body === undefined ? {} : {
    method: 'POST', headers: { 'x-nsw': '1', ...(raw ? {} : { 'Content-Type': 'application/json' }) }, body: raw ? body : JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error);
  return json;
}
const act = (p) => p.then(load).catch((e) => { alert(e.message); load(); });

// Een rij per geposte/geplande video per platform, met cijfers.
function posts() {
  const list = S.buffer.filter((p) => p.service !== 'youtube' || !S.settings.youtube || !Object.keys(S.youtube.videos).length).map((p) => ({
    platform: p.service, ref: p.id, at: p.dueAt, text: p.text, state: p.status === 'sent' ? 'online' : p.status === 'error' ? 'fout' : 'gepland', error: p.error,
    views: p.metrics.views || 0, likes: p.metrics.reactions || 0, comments: p.metrics.comments || 0, shares: p.metrics.shares || 0, saves: p.metrics.saves || 0, watch: p.metrics.averageTimeWatched,
  }));
  if (S.settings.youtube) for (const v of Object.values(S.youtube.videos)) list.push({ ...v, platform: 'youtube', ref: v.id, text: v.title, state: v.scheduled ? 'gepland' : 'online' });
  return list;
}

// Groepeert per tijdstip: wat staat waar.
function timeline() {
  const slots = [];
  const near = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) < 10 * 60e3;
  const at = (t) => {
    let s = slots.find((x) => near(x.at, t));
    if (!s) slots.push(s = { at: t, p: {} });
    return s;
  };
  const used = new Set();
  const all = posts();
  for (const item of S.items) {
    const s = at(item.slot);
    s.item = item; s.name = item.name;
    for (const [key] of PLATFORMS) {
      const st = item.platforms[key];
      const hit = all.find((p) => !used.has(p.ref) && p.platform === key && (p.ref === st.ref || near(p.at, st.at || item.slot)));
      if (hit) used.add(hit.ref);
      s.p[key] = hit ? { state: hit.state, views: hit.views, at: hit.at, error: hit.error }
        : { state: st.state === 'gepland' && Date.parse(st.at) < Date.now() ? 'online' : st.state, at: st.at, error: st.error };
    }
  }
  for (const p of all) {
    if (used.has(p.ref)) continue;
    const s = at(p.at);
    s.name ||= p.text.split('\n')[0];
    s.p[p.platform] ||= { state: p.state, views: p.views, at: p.at, error: p.error };
  }
  return slots;
}

function cards() {
  const all = posts();
  $('#cards').innerHTML = PLATFORMS.map(([key, label]) => {
    const list = all.filter((p) => p.platform === key);
    const online = list.filter((p) => p.state === 'online');
    const ch = key === 'youtube' && S.settings.youtube ? S.youtube.channel : null;
    const an = ch && S.youtube.analytics && !S.youtube.analytics.error ? S.youtube.analytics : null;
    const views = ch ? ch.views : sum(online, 'views');
    const likes = sum(online, 'likes');
    const history = S.followers[key];
    const followers = ch ? ch.followers : history.at(-1)?.value;
    const growth = history.length > 1 ? history.at(-1).value - history[0].value : null;
    const rate = views ? (100 * (likes + sum(online, 'comments') + sum(online, 'shares'))) / sum(online, 'views') : null;
    const stats = [
      ['Likes', num(likes)],
      ['Dislikes', key === 'youtube' ? num(an?.dislikes) : 'n.v.t.'],
      ['Reacties', num(sum(online, 'comments'))],
      key === 'youtube' ? ['Video\'s online', num(ch ? ch.videos : online.length)] : ['Gedeeld', num(sum(online, 'shares'))],
      ['Gem. views', num(online.length ? Math.round(sum(online, 'views') / online.length) : null)],
      ['Engagement', rate == null || !isFinite(rate) ? '–' : `${rate.toFixed(1).replace('.', ',')}%`],
    ];
    const manual = key !== 'youtube' && !(key === 'instagram' && S.settings.instagram);
    const note = key === 'youtube'
      ? (S.settings.youtube ? (S.youtube.analytics?.error ? `Dislikes niet beschikbaar: ${esc(S.youtube.analytics.error)}` : 'Dislikes komen ~2 dagen later binnen.') : 'Nog niet gekoppeld: enkel clips die via Buffer gingen, zonder dislikes.')
      : `${label} heeft geen dislikes. ${list.filter((p) => p.state === 'gepland').length}/10 gepland in Buffer.`;
    return `<article class="card" style="--c:var(--${key})">
      <h2>${label}<span class="muted">${online.length} posts</span></h2>
      <div class="hero">${num(views)}</div><span class="muted">views</span>
      <div class="stats">${stats.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>
      <div class="followers"><span><span class="muted">Volgers </span><b class="hero" style="font-size:24px">${num(followers)}</b>${growth ? ` <span class="muted">${growth > 0 ? '+' : ''}${growth}</span>` : ''}</span>
      ${manual ? `<input type="number" min="0" data-followers="${key}" placeholder="vul in" aria-label="Volgers ${label}">` : ''}</div>
      <small>${note}</small></article>`;
  }).join('');
}

function renderTimeline() {
  const now = Date.now();
  const slots = timeline().filter((s) => (range === 'next' ? Date.parse(s.at) > now - 30 * 60e3 : Date.parse(s.at) <= now))
    .sort((a, b) => (range === 'next' ? 1 : -1) * a.at.localeCompare(b.at));
  const days = Map.groupBy(slots, (s) => day(s.at));
  $('#timeline').innerHTML = [...days].map(([d, list]) => `<div class="day"><b>${d}</b><div class="slots">${list.map((s) => {
    const chips = PLATFORMS.map(([key, label, short]) => {
      const p = s.p[key];
      if (!p) return `<span class="chip off" style="--c:var(--line)">${short} niet gepland</span>`;
      const moved = p.at && Math.abs(Date.parse(p.at) - Date.parse(s.at)) > 10 * 60e3 ? ` (${day(p.at)} ${time(p.at)})` : '';
      const text = p.state === 'online' ? (p.views != null ? `${num(p.views)} views` : 'gepost') : p.state === 'wacht' ? 'wacht' : p.state === 'bezig' ? 'controleren' : p.state;
      return `<span class="chip ${p.state === 'fout' ? 'fout' : p.state === 'wacht' || p.state === 'bezig' ? 'off' : ''}" style="--c:var(--${key})" title="${esc(label)}: ${esc(p.error || p.state)}">${short} ${text}${moved}</span>`;
    }).join('');
    const item = s.item;
    const failed = item && Object.values(item.platforms).some((p) => p.state === 'fout');
    const removable = item?.source === 'dashboard' && Object.values(item.platforms).every((p) => p.state === 'wacht' || p.state === 'fout');
    return `<div class="slot"><span class="time">${time(s.at)}</span><span class="name" title="${esc(s.name)}">${esc(s.name)}</span><div class="chips">${chips}
      ${failed ? `<button data-retry="${item.id}">opnieuw</button>` : ''}${removable ? `<button data-remove="${item.id}">verwijder</button>` : ''}</div></div>`;
  }).join('')}</div></div>`).join('') || `<p class="muted">${range === 'next' ? 'Niets gepland. Sleep hierboven clips in het vak.' : 'Nog niets gepost.'}</p>`;
}

function bars(target, rows) {
  const max = Math.max(...rows.map((r) => r[1]), 1);
  $(target).innerHTML = rows.map(([label, value, n]) => `<div class="bar" data-tip="${esc(label)}\n${num(value)} views gemiddeld\n${n} posts"><span>${esc(label)}</span><div><i style="display:block;width:${(100 * value) / max}%"></i></div><b>${num(value)}</b></div>`).join('') || '<p class="muted">Nog geen cijfers.</p>';
}

function statistics() {
  const online = posts().filter((p) => p.state === 'online');
  const slots = timeline();
  const average = (groupOf) => [...Map.groupBy(online.filter((p) => groupOf(p)), groupOf)].map(([k, list]) => [k, Math.round(sum(list, 'views') / list.length), list.length]);

  const days = [...Map.groupBy([...online].sort((a, b) => a.at.localeCompare(b.at)), (p) => fmt(p.at, { day: 'numeric', month: 'numeric' }))].slice(-21);
  const max = Math.max(...days.map(([, l]) => sum(l, 'views')), 1);
  $('#legend').innerHTML = PLATFORMS.map(([k, l]) => `<span><i style="background:var(--${k})"></i>${l}</span>`).join('');
  $('#daily').innerHTML = days.length ? `<div class="columns">${days.map(([d, list]) => {
    const per = PLATFORMS.map(([k, l]) => [k, l, sum(list.filter((p) => p.platform === k), 'views')]);
    const tip = `${d}\n${per.map(([, l, v]) => `${l}: ${num(v)}`).join('\n')}`;
    return `<div class="col" data-tip="${tip}"><em>${num(sum(list, 'views'))}</em>${per.filter((x) => x[2]).map(([k, , v]) => `<u style="height:${(160 * v) / max}px;background:var(--${k})"></u>`).join('')}<span>${d}</span></div>`;
  }).join('')}</div>` : '<p class="muted">Nog geen cijfers.</p>';

  bars('#bySlot', average((p) => (S.settings.slots.includes(time(p.at)) ? time(p.at) : null)).sort((a, b) => S.settings.slots.indexOf(a[0]) - S.settings.slots.indexOf(b[0])));

  // Spreker = het stuk van de filmnaam voor " - "
  const nameAt = (p) => slots.find((s) => Math.abs(Date.parse(s.at) - Date.parse(p.at)) < 10 * 60e3)?.item?.name;
  bars('#bySpeaker', average((p) => nameAt(p)?.split(' - ')[0]).sort((a, b) => b[1] - a[1]).slice(0, 10));

  const clips = slots.map((s) => {
    const list = online.filter((p) => Math.abs(Date.parse(p.at) - Date.parse(s.at)) < 10 * 60e3);
    const per = Object.fromEntries(PLATFORMS.map(([k]) => [k, list.some((p) => p.platform === k) ? sum(list.filter((p) => p.platform === k), 'views') : null]));
    return { name: s.name, at: s.at, per, total: sum(list, 'views'), likes: sum(list, 'likes'), n: list.length };
  }).filter((c) => c.n).sort((a, b) => b.total - a.total).slice(0, 10);
  $('#best').innerHTML = `<div class="scroll"><table><tr><th>Clip</th><th>Gepost</th>${PLATFORMS.map(([, l]) => `<th>${l}</th>`).join('')}<th>Likes</th><th>Totaal views</th></tr>${clips.map((c) =>
    `<tr><td>${esc(c.name)}</td><td>${day(c.at)}</td>${PLATFORMS.map(([k]) => `<td>${num(c.per[k])}</td>`).join('')}<td>${num(c.likes)}</td><td><b>${num(c.total)}</b></td></tr>`).join('')}</table></div>`;
}

function pending() {
  const box = $('#pending');
  if (box.querySelector('details[open]')) return; // niet overschrijven tijdens aanpassen
  box.innerHTML = S.unplanned.length ? `<p class="muted" style="margin:14px 0 0">Nog niet ingepland (${S.unplanned.length}) <button data-all>Plan ze allemaal in</button></p>` + S.unplanned.slice(0, 12).map((c, i) =>
    `<div class="clip" data-i="${i}"><b>${esc(c.name)}</b><button class="primary" data-plan="${i}">Inplannen</button>
     <details><summary class="muted">Titel, tekst en tijdstip aanpassen</summary><div>
       <label>YouTube-titel<input name="title" maxlength="100" value="${esc(c.title)}"></label>
       <label>Beschrijving<textarea name="caption" rows="5">${esc(c.caption)}</textarea></label>
       <label>Tijdstip (leeg = volgende vrije plek)<input type="datetime-local" name="slot"></label>
     </div></details></div>`).join('') : '';
}

function render() {
  $('#auto').checked = S.settings.autoPost;
  $('#synced').textContent = S.sync.last ? `bijgewerkt ${day(S.sync.last)} ${time(S.sync.last)}` : '';
  $('#next').textContent = `${day(S.nextSlot)} ${time(S.nextSlot)}`;
  const missing = [!S.settings.buffer && 'Buffer-sleutel (TikTok en Instagram)', !S.settings.youtube && 'YouTube-koppeling'].filter(Boolean);
  $('#notice').textContent = missing.length ? `Nog te doen in Instellingen: ${missing.join(' en ')}.`
    : !S.settings.autoPost ? 'Automatisch posten staat uit: clips komen in de wachtrij maar worden nog niet verstuurd.' : '';
  if (!document.activeElement?.dataset.followers) cards();
  pending(); renderTimeline(); statistics();
  $('#log').innerHTML = S.log.map((l) => `<p class="${l.level}">${day(l.at)} ${time(l.at)} · ${esc(l.message)}</p>`).join('') || '<p class="muted">Nog leeg.</p>';
  $('#okBuffer').textContent = S.settings.buffer ? '✓ ingesteld' : '';
  $('#okGoogle').textContent = S.settings.youtube ? '✓ gekoppeld' : S.settings.googleClient ? '✓ ingesteld' : '';
  $('#okInsta').textContent = S.settings.instagram ? '✓ ingesteld' : '';
  $('#okPhone').textContent = S.settings.phone ? '✓ ingesteld' : '';
  $('#connectYt').hidden = !S.settings.googleClient;
  $('#redirectHelp').textContent = `Google Cloud: OAuth-client type "Desktop app". Zet de app op "In production", anders verloopt de koppeling na 7 dagen.`;
}

const load = async () => { S = window.nswLoad ? await window.nswLoad() : await api('/api/state'); render(); };

async function upload(files) {
  for (const file of files) {
    $('.drop-zone strong').textContent = `Bezig met ${file.name}…`;
    try {
      const { name } = await api(`/api/upload?name=${encodeURIComponent(file.name)}`, file, true);
      await api('/api/enqueue', { name });
    } catch (e) { alert(`${file.name}: ${e.message}`); }
  }
  $('.drop-zone strong').textContent = 'Sleep hier je afgewerkte clips';
  load();
}

const zone = $('.drop-zone');
zone.onclick = () => $('#file').click();
zone.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#file').click(); } };
$('#file').onchange = (e) => { upload([...e.target.files]); e.target.value = ''; };
for (const type of ['dragover', 'drop']) document.addEventListener(type, (e) => e.preventDefault());
zone.ondragover = () => zone.classList.add('over');
zone.ondragleave = () => zone.classList.remove('over');
zone.ondrop = (e) => { zone.classList.remove('over'); upload([...e.dataTransfer.files]); };

document.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.plan) {
    const row = b.closest('.clip');
    const slot = row.querySelector('[name=slot]').value;
    b.disabled = true;
    act(api('/api/enqueue', { name: S.unplanned[b.dataset.plan].name, title: row.querySelector('[name=title]').value, caption: row.querySelector('[name=caption]').value, slot: slot ? new Date(slot).toISOString() : null }));
  } else if ('all' in b.dataset) {
    if (!confirm(`${S.unplanned.length} clips inplannen op de volgende vrije plekken?`)) return;
    b.disabled = true;
    act((async () => { for (const c of S.unplanned) await api('/api/enqueue', { name: c.name }); })());
  } else if (b.dataset.remove) {
    if (confirm('Uit de wachtrij halen? De film gaat terug naar afgewerkt.')) act(api('/api/remove', { id: b.dataset.remove }));
  } else if (b.dataset.retry) act(api('/api/retry', { id: b.dataset.retry }));
  else if (b.dataset.r) {
    range = b.dataset.r;
    for (const t of $('#range').children) t.classList.toggle('on', t === b);
    renderTimeline();
  }
});
document.addEventListener('change', (e) => {
  const key = e.target.dataset.followers;
  if (key && e.target.value !== '') { const value = Number(e.target.value); e.target.blur(); act(api('/api/followers', { platform: key, value })); }
});
document.addEventListener('mousemove', (e) => {
  const t = e.target.closest('[data-tip]');
  const tip = $('#tip');
  tip.hidden = !t;
  if (t) { tip.textContent = t.dataset.tip; tip.style.left = `${Math.min(e.clientX + 14, innerWidth - 180)}px`; tip.style.top = `${e.clientY + 14}px`; }
});

$('#auto').onchange = (e) => {
  if (e.target.checked && !confirm('Automatisch posten aanzetten? Alles in de wachtrij wordt naar Buffer en YouTube gestuurd.')) { e.target.checked = false; return; }
  act(api('/api/settings', { autoPost: e.target.checked }));
};
$('#sync').onclick = async () => { $('#sync').disabled = true; await act(api('/api/sync', {})); $('#sync').disabled = false; };
$('#openSettings').onclick = () => $('#settings').showModal();
$('#settings form').onsubmit = (e) => {
  if (e.submitter.value === 'save') act(api('/api/settings', Object.fromEntries(new FormData(e.target))));
  e.target.reset();
};

load();
setInterval(() => { if (!$('#settings').open) load(); }, 30_000);
