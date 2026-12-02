/* See Shore Travel – site runtime: renders templates from content, applies edits, sends forms */
(function () {
  var C = window.SS || {};
  var API = C.api;
  var EN = C.lang === 'en';
  var q = new URLSearchParams(location.search);
  var SLUG = C.fixed || q.get('t') || C.slug;

  /* ---------- template renderer ---------- */
  function look(path, scope) {
    path = path.trim();
    if (path === 'true') return true;
    if (path === 'false') return false;
    var v = scope;
    var ks = path.split('.');
    for (var i = 0; i < ks.length; i++) { if (v == null) return undefined; v = v[ks[i]]; }
    return v;
  }
  function interp(s, scope) {
    return s.replace(/\{\{([^}]+)\}\}/g, function (m, p) { var v = look(p, scope); return v == null ? '' : String(v); });
  }
  function inert(html) { var t = document.createElement('template'); t.innerHTML = html; return t.content; }
  function walk(node, scope, top, bind) {
    var kids = Array.prototype.slice.call(node.childNodes);
    kids.forEach(function (c) {
      if (c.nodeType === 3) { if (c.nodeValue.indexOf('{{') > -1) c.nodeValue = interp(c.nodeValue, scope); return; }
      if (c.nodeType !== 1) return;
      var tag = c.tagName.toLowerCase();
      if (tag === 'sc-for') {
        var list = look(c.getAttribute('list').replace(/[{}]/g, ''), scope) || [];
        var as = c.getAttribute('as');
        var frag = document.createDocumentFragment();
        list.forEach(function (it, i) {
          var t = inert(c.innerHTML);
          var sc = Object.assign({}, scope); sc[as] = it; sc.$index = i;
          walk(t, sc, false, bind);
          frag.appendChild(t);
        });
        c.replaceWith(frag); return;
      }
      if (tag === 'sc-if') {
        var path = c.getAttribute('value').replace(/[{}]/g, '').trim();
        var v = look(path, scope);
        if (Array.isArray(v)) v = v.length > 0;
        if (top && (path === 'sent' || path === 'notSent')) {
          var d = document.createElement('div'); d.setAttribute('data-if', path); if (!v) d.hidden = true;
          var di = inert(c.innerHTML); walk(di, scope, top, bind); d.appendChild(di); c.replaceWith(d); return;
        }
        if (v) {
          var t2 = inert(c.innerHTML); walk(t2, scope, top, bind); c.replaceWith(t2);
        } else c.remove();
        return;
      }
      Array.prototype.slice.call(c.attributes).forEach(function (a) {
        if (a.value.indexOf('{{') < 0) return;
        var whole = a.value.match(/^\s*\{\{([^}]+)\}\}\s*$/);
        if (/^on[a-z]/i.test(a.name)) {
          var fn = whole && look(whole[1], scope);
          c.removeAttribute(a.name);
          if (typeof fn === 'function') {
            if (bind) c.addEventListener(a.name.slice(2).toLowerCase(), function (e) { e.preventDefault(); fn(); });
            else c.setAttribute('data-on', whole[1].trim().split('.').pop());
          }
          return;
        }
        c.setAttribute(a.name, interp(a.value, scope));
      });
      walk(c, scope, top, bind);
    });
  }
  function makeInst(props) {
    function DCLogic() { this.props = {}; this.state = {}; }
    DCLogic.prototype.setState = function (o) { Object.assign(this.state, o); if (this._r) this._r(); };
    DCLogic.prototype.forceUpdate = function () { if (this._r) this._r(); };
    var Comp = (new Function('DCLogic', window.SS_CODE + ';return Component;'))(DCLogic);
    var inst = new Comp(); inst.props = props || {}; return inst;
  }
  function mount(props, bind) {
    var inst = makeInst(props);
    var app = document.getElementById('app');
    inst._r = function () {
      var root = inert(window.SS_TPL);
      walk(root, inst.renderVals(), true, bind);
      app.innerHTML = ''; app.appendChild(root);
      after();
    };
    inst._r();
  }

  /* ---------- content edits (texts / images / videos) ---------- */
  var OVR = {};
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function applyOverrides() {
    document.querySelectorAll('[data-k]').forEach(function (el) {
      var v = OVR[el.getAttribute('data-k')];
      if (v == null || v === '') return;
      var tag = el.tagName;
      if (tag === 'IMG') { el.src = v; el.removeAttribute('srcset'); }
      else if (tag === 'VIDEO') { if (el.getAttribute('src') !== v) { el.src = v; try { el.load(); el.play(); } catch (e) {} } }
      else el.innerHTML = esc(v).replace(/\n/g, '<br>');
    });
  }

  /* ---------- links, language switch ---------- */
  var PAGE = null;
  function fixLinks() {
    if (!C.kind || C.kind === 'deals') return;
    var other = (C.kind === 'trip' ? 'trip' : 'event') + (EN ? '.html' : '-en.html');
    var hasOther = !PAGE || (EN ? !!PAGE.he : !!PAGE.en);
    document.querySelectorAll('a[href]').forEach(function (a) {
      var h = a.getAttribute('href');
      if (h.indexOf(other) === 0) {
        if (!hasOther) { a.style.display = 'none'; return; }
        a.setAttribute('href', other + '?t=' + encodeURIComponent(SLUG) + (h.indexOf('#') > -1 ? h.slice(h.indexOf('#')) : ''));
      }
    });
  }
  function after() {
    applyOverrides();
    fixLinks();
    var v = document.querySelector('video');
    if (v) { v.muted = true; var p = v.play(); if (p && p.catch) p.catch(function () {}); }
  }

  /* ---------- forms ---------- */
  function set(s) {
    document.querySelectorAll('[data-if=sent]').forEach(function (e) { e.hidden = !s; });
    document.querySelectorAll('[data-if=notSent]').forEach(function (e) { e.hidden = s; });
    if (s) { var d = document.querySelector('[data-if=sent]'); if (d) d.scrollIntoView({ block: 'center' }); }
  }
  function send(t) {
    var f = t.closest('form') || document.querySelector('form');
    if (!f || t.disabled) return;
    var E = f.elements, err = f.querySelector('.js-err');
    if (!err) {
      err = document.createElement('p'); err.className = 'js-err'; err.setAttribute('role', 'alert');
      err.style.cssText = 'margin:0;color:#B3261E;font-weight:700;font-size:15px;text-align:center';
      t.parentNode.insertBefore(err, t);
    }
    err.textContent = '';
    ['name', 'phone', 'email', 'consent'].forEach(function (k) { if (E[k]) E[k].style.boxShadow = ''; });
    var name = E.name.value.trim(), phone = E.phone.value.trim(), email = E.email.value.trim(), bad = [];
    var isTrip = !!E.count;
    if (!name) bad.push(E.name);
    if (phone.replace(/\D/g, '').length < 9) bad.push(E.phone);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) bad.push(E.email);
    if (isTrip && E.consent && !E.consent.checked) bad.push(E.consent);
    if (isTrip && E.payer && !E.payer.value.trim()) bad.push(E.payer);
    if (isTrip && E.paid && !E.paid.checked) bad.push(E.paid);
    if (bad.length) {
      bad.forEach(function (i) { i.style.boxShadow = '0 0 0 3px rgba(179,38,30,.35)'; });
      bad[0].focus();
      err.textContent = EN ? 'Please fill in a valid name, phone and email' + (isTrip ? ', accept the terms and confirm the deposit payment' : '')
                           : 'נא למלא שם, טלפון ואימייל תקינים' + (isTrip ? ', לאשר את התנאים ולאשר ששולמו דמי הרישום' : '');
      return;
    }
    var d = { page: SLUG, lang: EN ? 'en' : 'he', name: name, phone: phone, email: email,
              consent: E.consent && E.consent.checked ? '1' : '0' };
    if (isTrip) { d.count = E.count.value; d.notes = E.notes ? E.notes.value.trim() : '';
      if (E.payer) d.notes = (EN ? 'Bit payer: ' : 'שולם בביט ע"י: ') + E.payer.value.trim() + (d.notes ? ' | ' + d.notes : ''); }
    else {
      var ch = f.querySelector('.chip[aria-pressed=true]');
      d.interest = ch ? ch.textContent.trim() : '';
      d.destination = E.destination ? E.destination.value.trim() : '';
      ['city', 'when', 'party', 'notes'].forEach(function (k) { d[k] = E[k] ? E[k].value.trim() : ''; });
    }
    var old = t.innerHTML; t.disabled = true; t.style.opacity = '.6'; t.textContent = EN ? 'Sending…' : 'שולח…';
    fetch(API, { method: 'POST', mode: 'no-cors', body: new URLSearchParams(d) })
      .then(function () { t.disabled = false; t.style.opacity = ''; t.innerHTML = old; f.reset(); set(true); })
      .catch(function () { t.disabled = false; t.style.opacity = ''; t.innerHTML = old; err.textContent = EN ? 'Something went wrong – please try again' : 'משהו השתבש, נסו שוב'; });
  }
  document.addEventListener('click', function (e) {
    var w = e.target.closest('a.sw');
    if (w) {
      e.preventDefault();
      var sp = w.querySelectorAll('span'); var a = sp[0].getAttribute('style'), b = sp[1].getAttribute('style');
      sp[0].setAttribute('style', b); sp[1].setAttribute('style', a);
      setTimeout(function () { location.href = w.href; }, 280); return;
    }
    var t = e.target.closest('[data-on]'); if (!t) return;
    var n = t.getAttribute('data-on');
    if (n === 'send') { e.preventDefault(); send(t); }
    if (n === 'reset') { e.preventDefault(); set(false); }
    if (n === 'pick') {
      e.preventDefault();
      var g = t.parentNode, on = g.querySelector('.chip[aria-pressed=true]');
      if (on && on !== t) {
        var st = on.getAttribute('style'); on.setAttribute('style', t.getAttribute('style')); t.setAttribute('style', st);
        on.setAttribute('aria-pressed', 'false'); t.setAttribute('aria-pressed', 'true');
      }
    }
  });
  document.addEventListener('submit', function (e) { e.preventDefault(); var b = e.target.querySelector('[data-on=send]'); if (b) send(b); });

  /* ---------- home: featured trip ---------- */
  function fillFeatured(fp) {
    var sec = document.querySelector('[data-feat]');
    if (!sec) return;
    if (!fp) { sec.hidden = true; return; }
    var d = fp.d, href = (EN ? 'trip-en.html' : 'trip.html') + '?t=' + encodeURIComponent(fp.slug);
    function F(k) { return sec.querySelectorAll('[data-f="' + k + '"]'); }
    F('title').forEach(function (e) { e.textContent = d.title || ''; });
    F('subtitle').forEach(function (e) { e.textContent = d.subtitle || ''; });
    F('badge').forEach(function (e) { e.textContent = [d.type, d.duration].filter(Boolean).join(' · '); });
    F('lead').forEach(function (e) { e.textContent = d.lead || ''; });
    F('href').forEach(function (e) { e.setAttribute('href', href); e.setAttribute('aria-label', d.title || ''); });
    F('reg').forEach(function (e) { e.setAttribute('href', href + '#register'); });
    var img = d.homeImg || (d.gallery && d.gallery[0] && d.gallery[0].src) || d.hero;
    F('hero').forEach(function (e) { if (img) e.src = img; e.alt = d.title || ''; });
    F('meta').forEach(function (e) {
      var dot = '<span aria-hidden="true" style="width: 6px; height: 6px; border-radius: 50%; background: #B08A4E"></span>';
      e.innerHTML = [d.dates, d.guides ? (EN ? 'Guided by ' : 'בהדרכת ') + d.guides : ''].filter(Boolean)
        .map(function (m) { return '<span style="display: inline-flex; align-items: center; gap: 8px">' + dot + esc(m) + '</span>'; }).join('');
    });
    var th = (d.days || []).filter(function (x) { return x.img; }).slice(0, 3);
    F('thumbs').forEach(function (e) {
      if (!th.length) { e.style.display = 'none'; return; }
      e.innerHTML = th.map(function (x) { return '<img class="rv" src="' + esc(x.img) + '" alt="' + esc(x.alt || x.title || '') + '" loading="lazy">'; }).join('');
    });
    sec.hidden = false;
  }

  /* ---------- deals cards ---------- */
  function cardsFrom(list) {
    var cards = (list || []).map(function (p) {
      var d = p.d;
      return { key: p.cat || 'group', real: true, slot: false, type: d.type || '', title: d.title || '',
        meta: [d.country, d.duration, d.dates].filter(Boolean).join(' · '), text: d.cardText || d.lead || '',
        price: d.price || '', img: d.cardImg || d.hero || '', alt: d.title || '',
        href: (EN ? 'trip-en.html' : 'trip.html') + '?t=' + encodeURIComponent(p.slug),
        tags: d.highlights || [], featured: !!p.featured };
    });
    var feat = cards.filter(function (c) { return c.featured; })[0] || cards[0] || null;
    return { cards: cards.filter(function (c) { return c !== feat; }), feat: feat };
  }

  /* ---------- boot ---------- */
  var CK = 'ss-bundle-' + (EN ? 'en' : 'he');
  function useBundle(b) {
    OVR = (b && b.site) || {};
    if (C.kind === 'deals') { var x = cardsFrom(b.deals); mount({ cards: x.cards, feat: x.feat }, true); }
    else { applyOverrides(); if (C.home) fillFeatured(b.featured); }
  }

  /* ---------- trips with a deposit: the payment step is part of the registration ---------- */
  function injectPay(d) {
    if (!d || !d.payUrl) return;
    var f = document.querySelector('form'); if (!f || f.querySelector('.paystep') || !f.elements.count) return;
    var amt = d.payAmount || '', due = d.balanceDue || '';
    var T = EN ? { s1: 'Step 1 · Pay the ' + amt + ' registration deposit', n: 'Registration is not valid without it. The rest of the trip payment is due by ' + due + '.', b: 'Pay ' + amt + ' with Bit', s2: 'Step 2 · Your details', pl: 'Name and phone used for the Bit payment', pc: 'I paid the ' + amt + ' registration deposit via Bit', foot: 'Your place is confirmed once Rachel sees the deposit.' }
                 : { s1: 'שלב 1 · תשלום דמי רישום ' + amt, n: 'ללא תשלום דמי הרישום ההרשמה אינה תקפה. יתרת התשלום על הטיול עד ' + due + '.', b: 'לתשלום ' + amt + ' ב-Bit', s2: 'שלב 2 · הפרטים שלכם', pl: 'שם וטלפון שבהם בוצע התשלום בביט', pc: 'שילמתי את דמי הרישום (' + amt + ') בביט', foot: 'המקום שלכם מאושר לאחר שרחל רואה את התשלום.' };
    var box = document.createElement('div'); box.className = 'paystep';
    box.style.cssText = 'border:2px solid #B08A4E;background:#FBF8F2;border-radius:22px;padding:20px;display:flex;flex-direction:column;gap:12px;text-align:start';
    box.innerHTML = '<div style="font-weight:800;font-size:19px;color:#1B2A30">' + esc(T.s1) + '</div><div style="font-size:15.5px;color:#24424C">' + esc(T.n) + '</div>' +
      '<a href="' + esc(d.payUrl) + '" target="_blank" rel="noopener" style="display:flex;align-items:center;justify-content:center;height:54px;border-radius:999px;background:#1B2A30;color:#FBF8F2;font-weight:700;font-size:18px;text-decoration:none">' + esc(T.b) + '</a>';
    var h = f.querySelector('h3'); var step2 = document.createElement('div');
    step2.style.cssText = 'font-weight:800;font-size:19px;color:#1B2A30;margin-top:4px'; step2.textContent = T.s2;
    if (h) { h.after(box); box.after(step2); } else { f.prepend(step2); f.prepend(box); }
    var cons = f.querySelector('input[name=consent]'); var cl = cons && cons.closest('label'); var inpStyle = f.querySelector('input[name=name]').getAttribute('style');
    var pl = document.createElement('label'); pl.style.cssText = 'display:flex;flex-direction:column;gap:6px;font-size:16px;font-weight:600';
    pl.innerHTML = esc(T.pl) + '<input type="text" name="payer" style="' + inpStyle + '">';
    var pc = document.createElement('label'); pc.style.cssText = 'display:flex;align-items:flex-start;gap:10px;font-size:15.5px;color:#24424C;font-weight:700';
    pc.innerHTML = '<input type="checkbox" name="paid" style="width:20px;height:20px;margin:3px 0 0;accent-color:#1B2A30"><span>' + esc(T.pc) + '</span>';
    if (cl) { cl.before(pl); cl.before(pc); } else { f.appendChild(pl); f.appendChild(pc); }
    var btn = f.querySelector('[data-on=send]'); var p = btn && btn.nextElementSibling;
    if (p && p.tagName === 'P') p.textContent = T.foot;
  }

  /* ---------- trips: registration and cancellation terms inside the form ---------- */
  function injectTerms(d) {
    if (!d || !d.terms || !d.terms.length) return;
    var f = document.querySelector('form'); if (!f || f.querySelector('.terms') || !f.elements.count) return;
    var det = document.createElement('details'); det.className = 'terms'; det.id = 'terms';
    det.style.cssText = 'border:1px solid rgba(27,42,48,.18);border-radius:16px;padding:14px 16px;background:#FBF8F2;font-size:15.5px;color:#24424C';
    det.innerHTML = '<summary style="cursor:pointer;font-weight:800;color:#1B2A30">' + esc(d.termsTitle || (EN ? 'Registration and cancellation terms' : 'תנאי הרשמה וביטול')) + '</summary>' +
      '<ul style="margin:10px 0 0;padding-inline-start:20px;display:flex;flex-direction:column;gap:6px">' + d.terms.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' +
      (d.termsUrl ? '<a href="' + esc(d.termsUrl) + '" target="_blank" rel="noopener" style="display:inline-block;margin-top:10px;color:#8A6A2F;font-weight:700">' + esc(d.termsMore || '') + '</a>' : '');
    var cons = f.querySelector('input[name=consent]'); var cl = cons && cons.closest('label');
    if (cl) cl.before(det); else f.appendChild(det);
    if (cl) cl.querySelectorAll('a[href="#register"]').forEach(function (a) {
      a.setAttribute('href', '#terms');
      a.addEventListener('click', function (e) { e.preventDefault(); det.open = true; det.scrollIntoView({ block: 'center', behavior: 'smooth' }); });
    });
  }
  function boot() {
    if (!API) return;
    if (C.kind === 'trip' || C.kind === 'event') {
      fetch(API + '?api=page&slug=' + encodeURIComponent(SLUG) + '&lang=' + (EN ? 'en' : 'he'))
        .then(function (r) { return r.text(); }).then(function (t) { return JSON.parse(t.split('"/img/').join('"img/')); })
        .then(function (r) {
          if (!r.ok) { if (!C.seed || SLUG !== C.slug) notFound(); return; }
          PAGE = r.page; OVR = r.site || {};
          var data = (EN ? r.page.en : r.page.he) || r.page.he || r.page.en;
          if (C.over) data = Object.assign({}, data, C.over[EN ? 'en' : 'he'] || {});
          var props = {}; props[C.kind === 'trip' ? 'trip' : 'ev'] = data;
          mount(props, false);
          if (C.kind === 'trip') { injectPay(data); injectTerms(data); }
          if (data && data.title) document.title = data.title + ' – See Shore Travel';
        }).catch(function () {});
      return;
    }
    try { var c = JSON.parse(localStorage.getItem(CK) || 'null'); if (c) useBundle(c); } catch (e) {}
    fetch(API + '?api=bundle&lang=' + (EN ? 'en' : 'he'))
      .then(function (r) { return r.text(); }).then(function (t) { return JSON.parse(t.split('"/img/').join('"img/')); })
      .then(function (b) { if (!b.ok) return; try { localStorage.setItem(CK, JSON.stringify(b)); } catch (e) {} useBundle(b); })
      .catch(function () {});
  }
  function notFound() {
    var app = document.getElementById('app');
    app.innerHTML = '<div style="min-height:70vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;padding:40px 20px;text-align:center;background:#F2EEE6;color:#071A20;font-family:Assistant,Arial,sans-serif">' +
      '<h1 style="margin:0;font-family:\'Frank Ruhl Libre\',serif;font-size:40px">' + (EN ? 'This page isn’t available' : 'העמוד הזה לא זמין') + '</h1>' +
      '<a href="' + (EN ? 'en.html' : 'index.html') + '" style="font-weight:700">' + (EN ? 'Back to See Shore Travel' : 'חזרה ל-See Shore Travel') + '</a></div>';
  }
  var PREVIEW = q.get('preview') === '1';
  if (PREVIEW) {
    window.addEventListener('message', function (e) {
      var hn = new URL(e.origin).hostname; if (!/\.googleusercontent\.com$/.test(hn) && hn !== 'localhost') return;
      var m = e.data || {};
      if (m.type === 'ss-preview') {
        if (C.kind === 'trip' || C.kind === 'event') {
          OVR = m.site || {}; PAGE = m.page || null;
          var props = {}; props[C.kind === 'trip' ? 'trip' : 'ev'] = m.data || {};
          mount(props, false);
        } else useBundle(m.bundle || {});
      }
      if (m.type === 'ss-focus') {
        var el = document.querySelector('[data-k="' + m.k + '"]') || (m.sel && document.querySelector(m.sel));
        document.querySelectorAll('.ss-hl').forEach(function (x) { x.classList.remove('ss-hl'); });
        if (el) { el.classList.add('ss-hl'); el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
      }
    });
    var st = document.createElement('style');
    st.textContent = '.ss-hl{outline:3px solid #E3A21A!important;outline-offset:4px;border-radius:6px;transition:outline-color .3s}';
    document.head.appendChild(st);
    try { parent.postMessage({ type: 'ss-ready', kind: C.kind, lang: C.lang }, '*'); } catch (e) {}
    after();
    return;
  }
  if (C.kind === 'trip' || C.kind === 'event') { if (!C.seed || SLUG !== C.slug) document.getElementById('app').style.visibility = 'hidden'; }
  after();
  boot();
  if (C.kind === 'trip' || C.kind === 'event') {
    // reveal after content arrives (or after 4s fallback)
    var reveal = function () { document.getElementById('app').style.visibility = ''; };
    var mo = new MutationObserver(reveal); mo.observe(document.getElementById('app'), { childList: true });
    setTimeout(reveal, 4000);
  }
})();
