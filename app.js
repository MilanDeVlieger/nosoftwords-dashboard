const $ = (s) => document.querySelector(s);
const PLATFORMS = [['youtube', 'YouTube', 'YT'], ['tiktok', 'TikTok', 'TT'], ['instagram', 'Instagram', 'IG']];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (n) => (n == null ? '–' : Intl.NumberFormat('nl-BE', { notation: n >= 10000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(n));
const fmt = (d, o) => new Intl.DateTimeFormat('nl-BE', { timeZone: 'Europe/Brussels', ...o }).format(new Date(d));
const time = (d) => fmt(d, { hour: '2-digit', minute: '2-digit' });
const day = (d) => fmt(d, { weekday: 'short', day: 'numeric', month: 'short' });
const sum = (list, key) => list.reduce((a, x) => a + (x[key] || 0), 0);
const PER_PAGE = { clips: 10, days: 7 };
const page = { clips: 1, days: 1 };
let S, range = 'next';

const REMOTE = Boolean(window.nswLoad);
// "Spreker - Titel" uit elkaar halen
const split = (name) => { const i = name.indexOf(' - '); return i < 0 ? ['', name] : [name.slice(0, i), name.slice(i + 3)]; };

// Voorbeeldbeeld van een film; op de pc opent een klik de video.
let thumbs = null;
function thumb(name) {
  if (!name) return '<span class="thumb"></span>';
  if (REMOTE) return thumbs?.[name] ? `<span class="thumb"><img src="data:image/webp;base64,${thumbs[name]}" alt=""></span>` : '<span class="thumb"></span>';
  return `<button class="thumb" data-play="${esc(name)}" aria-label="Bekijk ${esc(name)}"><img src="/media/thumb?name=${encodeURIComponent(name)}" alt="" loading="lazy"></button>`;
}

let toastTimer;
function toast(message) {
  $('#toast').textContent = message === 'Failed to fetch' ? 'Het dashboard op de pc draait niet. Start start.cmd.' : message;
  $('#toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 7000);
}

// Paginabalk: geeft het stuk van de lijst voor deze pagina en tekent de knoppen.
function paginate(key, list, target, noun) {
  const size = PER_PAGE[key], pages = Math.max(1, Math.ceil(list.length / size));
  page[key] = Math.min(page[key], pages);
  const now = page[key], from = (now - 1) * size;
  const shown = [...new Set([1, now - 1, now, now + 1, pages])].filter((n) => n >= 1 && n <= pages);
  const button = (n, label, extra = '') => `<button data-page="${key}:${n}" ${extra}>${label}</button>`;
  $(target).innerHTML = pages < 2 ? '' : `<nav class="pager" aria-label="Pagina's"><span>${from + 1}–${Math.min(from + size, list.length)} van ${list.length} ${noun}</span><div>
    ${button(now - 1, '←', `aria-label="Vorige pagina" ${now === 1 ? 'disabled' : ''}`)}
    ${shown.map((n, i) => (i && n - shown[i - 1] > 1 ? '<i>…</i>' : '') + button(n, n, `aria-label="Pagina ${n}" ${n === now ? 'aria-current="page"' : ''}`)).join('')}
    ${button(now + 1, '→', `aria-label="Volgende pagina" ${now === pages ? 'disabled' : ''}`)}</div></nav>`;
  return list.slice(from, from + size);
}

async function api(path, body, raw) {
  const res = await fetch(path, body === undefined ? {} : {
    method: 'POST', headers: { 'x-nsw': '1', ...(raw ? {} : { 'Content-Type': 'application/json' }) }, body: raw ? body : JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error);
  return json;
}
const act = (p) => p.catch((e) => toast(e.message)).then(() => load(true));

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
    const planned = list.filter((p) => p.state === 'gepland').length;
    const note = key === 'youtube'
      ? (S.settings.youtube ? `${planned} gepland. ${S.youtube.analytics?.error ? `Dislikes niet beschikbaar: ${esc(S.youtube.analytics.error)}` : 'Dislikes lopen ongeveer 2 dagen achter.'}` : 'Nog niet gekoppeld: alleen clips die via Buffer gingen.')
      : `${planned} van 10 plekken in Buffer gevuld. ${label} toont geen dislikes.`;
    return `<article class="card" style="--c:var(--${key})">
      <h2>${label}</h2>
      <div class="card-main"><div><b>${num(views)}</b><span>views</span></div>
        <div><b>${num(followers)}</b><span>volgers${growth ? ` (${growth > 0 ? '+' : ''}${growth})` : ''}</span>
        ${manual ? `<input type="number" min="0" data-followers="${key}" placeholder="Vul aantal in" aria-label="Volgers ${label}">` : ''}</div></div>
      <div class="stats">${stats.map(([k, v]) => `<div><b>${v}</b><span>${k}</span></div>`).join('')}</div>
      <small>${note}</small></article>`;
  }).join('');
}

function countdown(at) {
  const min = Math.max(0, Math.round((Date.parse(at) - Date.now()) / 60e3));
  if (min < 60) return `over ${min} min`;
  if (min < 48 * 60) return `over ${Math.floor(min / 60)} u ${min % 60} min`;
  return `over ${Math.floor(min / 1440)} dagen`;
}

function nextUp() {
  const [first, ...rest] = timeline().filter((s) => Date.parse(s.at) > Date.now()).sort((a, b) => a.at.localeCompare(b.at));
  if (!first) {
    $('#nextUp').innerHTML = '<div class="next"><div class="next-main"><h2>Er staat niets gepland</h2><p><a href="#clips">Kies clips om in te plannen</a></p></div></div>';
    return;
  }
  const [speaker, title] = split(first.name);
  $('#nextUp').innerHTML = `<div class="next">
    <div class="next-time"><b>${time(first.at)}</b><span>${day(first.at)}</span><span>${countdown(first.at)}</span></div>
    ${thumb(first.item?.name)}<div class="next-main"><p>${esc(speaker || 'Volgende video')}</p><h2>${esc(title)}</h2></div>
    ${rest.length ? `<ol aria-label="Daarna">${rest.slice(0, 4).map((s) => `<li><b>${fmt(s.at, { weekday: 'short' })} ${time(s.at)}</b><span title="${esc(s.name)}">${esc(split(s.name)[1])}</span></li>`).join('')}</ol>` : ''}</div>`;
}

function renderTimeline() {
  const now = Date.now();
  const slots = timeline().filter((s) => (range === 'next' ? Date.parse(s.at) > now - 30 * 60e3 : Date.parse(s.at) <= now))
    .sort((a, b) => (range === 'next' ? 1 : -1) * a.at.localeCompare(b.at));
  const days = paginate('days', [...Map.groupBy(slots, (s) => day(s.at))], '#timelinePager', 'dagen');
  $('#timeline').innerHTML = days.map(([d, list]) => `<div class="day"><h3>${d}</h3><div>${list.map((s) => {
    const chips = PLATFORMS.map(([key, label, short]) => {
      const p = s.p[key];
      if (!p) return `<span class="chip wait" style="--c:var(--line)">${short} niet gepland</span>`;
      const moved = p.at && Math.abs(Date.parse(p.at) - Date.parse(s.at)) > 10 * 60e3 ? ` (${day(p.at)} ${time(p.at)})` : '';
      const text = p.state === 'online' ? (p.views != null ? num(p.views) : 'gepost') : p.state === 'wacht' ? 'wacht' : p.state === 'bezig' ? 'controleren' : p.state;
      return `<span class="chip ${p.state === 'fout' ? 'fout' : p.state === 'wacht' || p.state === 'bezig' ? 'wait' : ''}" style="--c:var(--${key})" title="${esc(label)}: ${esc(p.error || (p.state === 'online' ? `${text} views` : p.state))}">${short} ${text}${moved}</span>`;
    }).join('');
    const item = s.item;
    const failed = item && Object.values(item.platforms).some((p) => p.state === 'fout');
    const removable = item?.source === 'dashboard' && Object.values(item.platforms).every((p) => p.state === 'wacht' || p.state === 'fout');
    const [speaker, title] = split(s.name);
    return `<div class="slot"><time>${time(s.at)}</time>${thumb(s.item?.name)}<div><strong>${esc(title)}</strong><span class="muted">${esc(speaker)}</span></div><div class="chips">${chips}
      ${failed ? `<button data-retry="${item.id}">Opnieuw</button>` : ''}${removable ? `<button data-remove="${item.id}">Verwijder</button>` : ''}</div></div>`;
  }).join('')}</div></div>`).join('') || `<p>${range === 'next' ? 'Er staat niets gepland. Kies clips bij het tabblad Clips.' : 'Nog niets gepost.'}</p>`;
}

function bars(target, rows) {
  const max = Math.max(...rows.map((r) => r[1]), 1);
  $(target).innerHTML = rows.map(([label, value, n]) => `<div class="bar" data-tip="${esc(label)}\n${num(value)} views gemiddeld\n${n} posts"><span>${esc(label)}</span><div><i style="width:${(100 * value) / max}%"></i></div><b>${num(value)}</b></div>`).join('') || '<p class="muted">Nog geen cijfers.</p>';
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
    return `<div class="col" data-tip="${tip}"><em>${num(sum(list, 'views'))}</em>${per.filter((x) => x[2]).map(([k, , v]) => `<u style="height:${(185 * v) / max}px;background:var(--${k})"></u>`).join('')}<span>${d}</span></div>`;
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

function pending(force) {
  const box = $('#pending');
  if (!force && box.querySelector('.edit:not([hidden])')) return; // niet overschrijven tijdens aanpassen
  const query = $('#search').value.trim().toLowerCase();
  const list = S.unplanned.filter((c) => `${c.name} ${c.title}`.toLowerCase().includes(query));
  $('#planAll').hidden = !S.unplanned.length;
  box.innerHTML = paginate('clips', list, '#pendingPager', 'clips').map((c) => {
    const [speaker] = split(c.name);
    return `<div class="clip" data-name="${esc(c.name)}">${thumb(c.name)}<div><h3>${esc(c.title.replace(/ \| [^|]*$/, ''))}</h3><span>${esc(speaker)}${c.twin ? ' (andere versie al gepland)' : c.written ? '' : ' (standaardtekst, pas nog aan)'}</span></div>
      <button data-edit aria-expanded="false">Aanpassen</button><button class="primary" data-plan>Inplannen</button>
      <div class="edit" hidden>
        <label>YouTube-titel<input name="title" maxlength="100" value="${esc(c.title)}"></label>
        <label>Tekst voor TikTok en Instagram (YouTube krijgt "Speaker: ${esc(speaker)}" in plaats van de vraag)<textarea name="caption" rows="9">${esc(c.caption)}</textarea></label>
        <label>Tijdstip (leeg = eerste vrije plek)<input type="datetime-local" name="slot"></label>
      </div></div>`;
  }).join('') || `<p>${query ? 'Geen clip gevonden met die zoekterm.' : 'Alles is ingepland. Sleep hierboven nieuwe clips in het vak.'}</p>`;
}

function showTab() {
  const wanted = location.hash.slice(1);
  const tab = document.querySelector(`[data-tab="${CSS.escape(wanted)}"]`) ? wanted : 'overzicht';
  for (const s of document.querySelectorAll('[data-tab]')) s.hidden = s.dataset.tab !== tab;
  for (const a of document.querySelectorAll('#tabs a')) a.hash === `#${tab}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
}

function render(force) {
  $('#auto').checked = S.settings.autoPost;
  $('#synced').textContent = S.sync.last ? `bijgewerkt ${day(S.sync.last)} ${time(S.sync.last)}` : '';
  $('#next').textContent = `${day(S.nextSlot)} ${time(S.nextSlot)}`;
  const missing = [!S.settings.buffer && 'Buffer-sleutel (TikTok en Instagram)', !S.settings.youtube && 'YouTube-koppeling'].filter(Boolean);
  $('#notice').textContent = missing.length ? `Nog te doen in Instellingen: ${missing.join(' en ')}.`
    : !S.settings.autoPost ? 'Automatisch posten staat uit: clips komen in de wachtrij maar worden nog niet verstuurd.' : '';
  $('#clipCount').textContent = S.unplanned.length || '';
  if (!document.activeElement?.dataset.followers) cards();
  nextUp(); pending(force); renderTimeline(); statistics();
  $('#log').innerHTML = S.log.map((l) => `<p class="${l.level}">${day(l.at)} ${time(l.at)} · ${esc(l.message === 'fetch failed' ? 'Geen internet, wordt later opnieuw geprobeerd' : l.message)}</p>`).join('') || '<p class="muted">Nog leeg.</p>';
  $('#okBuffer').textContent = S.settings.buffer ? '✓ ingesteld' : '';
  $('#okGoogle').textContent = S.settings.youtube ? '✓ gekoppeld' : S.settings.googleClient ? '✓ ingesteld' : '';
  $('#okInsta').textContent = S.settings.instagram ? '✓ ingesteld' : '';
  $('#okPhone').textContent = S.settings.phone ? '✓ ingesteld' : '';
  $('#connectYt').hidden = !S.settings.googleClient;
}

const load = async (force) => {
  try { S = REMOTE ? await window.nswLoad() : await api('/api/state'); } catch (e) { toast(e.message); return; }
  render(force === true);
  if (REMOTE && !thumbs) { thumbs = {}; window.nswThumbs().then((t) => { thumbs = t; render(true); }).catch(() => {}); }
};

async function upload(files) {
  for (const file of files) {
    $('.drop-zone strong').textContent = `Bezig met ${file.name}…`;
    try {
      const { name } = await api(`/api/upload?name=${encodeURIComponent(file.name)}`, file, true);
      await api('/api/enqueue', { name });
    } catch (e) { toast(`${file.name}: ${e.message}`); }
  }
  $('.drop-zone strong').textContent = 'Sleep hier je afgewerkte clips';
  load(true);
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
  const row = b.closest('.clip');
  if (b.dataset.play) {
    $('#playerTitle').textContent = b.dataset.play;
    $('#player video').src = `/media/video?name=${encodeURIComponent(b.dataset.play)}`;
    $('#player').showModal();
    $('#player video').play().catch(() => {});
  } else if ('plan' in b.dataset) {
    const slot = row.querySelector('[name=slot]').value;
    const twin = S.unplanned.find((c) => c.name === row.dataset.name)?.twin;
    if (twin && !confirm(`Een andere versie is al gepland of gepost: "${twin}". Toch nog eens inplannen?`)) return;
    b.disabled = true;
    act(api('/api/enqueue', { name: row.dataset.name, again: Boolean(twin), title: row.querySelector('[name=title]').value, caption: row.querySelector('[name=caption]').value, slot: slot ? new Date(slot).toISOString() : null }));
  } else if ('edit' in b.dataset) {
    const box = row.querySelector('.edit');
    box.hidden = !box.hidden;
    b.setAttribute('aria-expanded', !box.hidden);
    b.textContent = box.hidden ? 'Aanpassen' : 'Sluiten';
  } else if (b.dataset.page) {
    const [key, n] = b.dataset.page.split(':');
    page[key] = Number(n);
    if (key === 'clips') pending(true); else renderTimeline();
    const block = $(key === 'clips' ? '#pending' : '#timeline').closest('.block');
    window.scrollTo({ top: block.getBoundingClientRect().top + scrollY - ($('.topbar').offsetHeight + 12) });
    $(`${key === 'clips' ? '#pendingPager' : '#timelinePager'} [aria-current]`)?.focus({ preventScroll: true });
  } else if ('all' in b.dataset) {
    const fresh = S.unplanned.filter((c) => !c.twin); // andere versies van geplande clips niet
    if (!fresh.length) return toast('Er is niets nieuws om in te plannen.');
    if (!confirm(`${fresh.length} clips inplannen op de volgende vrije plekken?`)) return;
    b.disabled = true;
    act((async () => { for (const c of fresh) await api('/api/enqueue', { name: c.name }); })()).then(() => { b.disabled = false; });
  } else if (b.dataset.remove) {
    if (confirm('Uit de wachtrij halen? De film gaat terug naar afgewerkt.')) act(api('/api/remove', { id: b.dataset.remove }));
  } else if (b.dataset.retry) act(api('/api/retry', { id: b.dataset.retry }));
  else if (b.dataset.r) {
    range = b.dataset.r;
    page.days = 1;
    for (const t of $('#range').children) { t.classList.toggle('on', t === b); t.setAttribute('aria-pressed', t === b); }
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

$('#search').oninput = () => { page.clips = 1; pending(true); };
window.addEventListener('hashchange', () => { showTab(); scrollTo(0, Math.min(scrollY, $('.topbar').offsetTop)); });

$('#auto').onchange = (e) => {
  if (e.target.checked && !confirm('Automatisch posten aanzetten? Alles in de wachtrij wordt naar Buffer en YouTube gestuurd.')) { e.target.checked = false; return; }
  act(api('/api/settings', { autoPost: e.target.checked }));
};
$('#sync').onclick = async () => { $('#sync').disabled = true; await act(api('/api/sync', {})); $('#sync').disabled = false; };
$('#player').onclose = () => { const v = $('#player video'); v.pause(); v.removeAttribute('src'); v.load(); };
$('#openSettings').onclick = () => $('#settings').showModal();
$('#settings form').onsubmit = (e) => {
  if (e.submitter.value === 'save') act(api('/api/settings', Object.fromEntries(new FormData(e.target))));
  e.target.reset();
};

showTab();
load();
setInterval(() => { if (!$('#settings').open) load(); }, 30_000);
