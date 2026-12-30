(function () {
  'use strict';

  var MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  var state = { contratos: [], regras: { PJ: {}, PF: {} }, operadoras: [], current: null, pay: null, rulesTab: 'PJ' };
  var $ = function (id) { return document.getElementById(id); };
  var brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  var brl0 = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
  function money(v) { return brl.format(v || 0); }
  function moneyShort(v) {
    if (v >= 1e6) return 'R$ ' + (v / 1e6).toFixed(1).replace('.', ',') + ' mi';
    if (v >= 1e4) return 'R$ ' + Math.round(v / 1e3) + ' mil';
    return brl0.format(v || 0);
  }

  /* ---------- utilidades ---------- */
  function api(path, opts) {
    opts = opts || {};
    opts.headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
    opts.credentials = 'same-origin';
    return fetch('/negociofechado/api' + path, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { j._status = r.status; return j; });
    });
  }
  function toast(msg) {
    var t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }
  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'class') n.className = attrs[k];
      else n.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c != null) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  function svg(tag, attrs) {
    var n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    return n;
  }
  function openDlg(d) { if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', ''); }
  function closeDlg(d) { if (typeof d.close === 'function') d.close(); else d.removeAttribute('open'); }
  function parseBRL(v) {
    var s = String(v == null ? '' : v).replace(/[^\d,.-]/g, '');
    if (s.indexOf(',') !== -1) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    var n = parseFloat(s);
    return isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
  }
  function pct(n) { return String(n).replace('.', ','); }
  function ruleText(r) { return r.parcelas.map(pct).join('/') + '%' + (r.vitalicio ? ' + ' + pct(r.vitalicio) + '% vitalício' + (r.vitalicioMeses ? ' por ' + r.vitalicioMeses + ' meses' : '') : ''); }
  function brDate(iso) { if (!iso) return ''; var p = iso.split('-'); return p[2] + '/' + p[1] + '/' + p[0]; }

  /* ---------- meses ---------- */
  function idxOf(iso) { var p = String(iso).split('-'); return Number(p[0]) * 12 + Number(p[1]) - 1; }
  function ymOf(idx) { var y = Math.floor(idx / 12), m = idx % 12; return y + '-' + String(m + 1).padStart(2, '0'); }
  function labelOf(idx) { return MESES[idx % 12] + '/' + String(Math.floor(idx / 12)).slice(2); }
  function nowIdx() { var d = new Date(); return d.getFullYear() * 12 + d.getMonth(); }

  /* ---------- regra de comissão ---------- */
  function ruleOf(c) { var t = state.regras[c.tipoPessoa] || {}; return t[c.operadora] || null; }
  /* ISS retido na fonte: tudo que aparece na tela é o valor líquido (o que realmente cai na conta).
     No banco os valores continuam brutos; o que é digitado é líquido e convertido de volta. */
  function issOp(op) { var m = (state.regras && state.regras.ISS) || {}; return Number(m[op]) || 0; }
  function r2(v) { return Math.round(v * 100) / 100; }
  function net(c, v) { var i = issOp(c.operadora); return v == null ? v : (i ? r2(v * (1 - i / 100)) : v); }
  function gross(c, v) { var i = issOp(c.operadora); return v == null ? v : (i ? r2(v / (1 - i / 100)) : v); }
  function pgVal(c, pg, a) { return pg.valor != null ? net(c, pg.valor) : (a ? a.v : 0); }
  function problemOf(c) {
    var hasAdj = (c.vitalicioAjustes || []).length > 0;
    if (!c.valor && !hasAdj) return 'sem valor mensal';
    if (!c.vigencia) return 'sem data de vigência';
    if (!c.operadora) return 'sem operadora';
    if (!ruleOf(c) && !hasAdj) return 'sem regra de comissão para ' + c.operadora + ' ' + c.tipoPessoa;
    return '';
  }
  /**
   * Calendário do contrato: em que mês cai cada parcela e quando começa o vitalício.
   * P1 = mês da vigência. P2, P3… vêm em sequência, a não ser que tenham mês definido manualmente (parcelasMeses).
   * Parcelas extras (P4, P5…) podem existir por posição manual ou por valor lançado logo após a última parcela.
   */
  function sched(c) {
    if (!c.vigencia) return null;
    var r = ruleOf(c), N = r ? r.parcelas.length : 0, pm = c.parcelasMeses || {}, pv = c.parcelasValores || {};
    var total = N;
    Object.keys(pm).forEach(function (k) { if (Number(k) > total) total = Number(k); });
    var m = {}, byMonth = {}, prev = null;
    for (var n = 1; n <= total; n++) {
      var mi = n === 1 ? idxOf(c.vigencia) : (pm[n] ? idxOf(pm[n]) : prev + 1);
      m[n] = mi; byMonth[mi] = n; prev = mi;
    }
    var last = total ? Math.max.apply(null, Object.keys(m).map(function (k) { return m[k]; })) : idxOf(c.vigencia) - 1;
    while (pv[ymOf(last + 1)] != null && byMonth[last + 1] == null) { total++; m[total] = last + 1; byMonth[last + 1] = total; last++; }
    var vitEnd = Infinity;
    if (c.vitalicioAte) vitEnd = idxOf(c.vitalicioAte);
    else if (r && r.vitalicioMeses) vitEnd = last + r.vitalicioMeses;
    return { total: total, N: N, r: r, m: m, byMonth: byMonth, vitStart: last + 1, vitEnd: vitEnd };
  }
  /** Valor do vitalício num mês: última alteração manual até o mês, senão regra (valor × %) */
  function vitAt(c, mi) {
    var adj = null;
    (c.vitalicioAjustes || []).forEach(function (a) { if (idxOf(a.desde) <= mi) adj = a; });
    if (adj) return { v: adj.valor, manual: true, desde: adj.desde };
    var r = ruleOf(c);
    if (r && r.vitalicio > 0 && c.valor) return { v: c.valor * r.vitalicio / 100, manual: false };
    return null;
  }
  /** Comissão prevista de um contrato num mês: {v, kind:'p'|'v', n, manual, extra, regra} ou null */
  function amountAt(c, mi) {
    var a = grossAt(c, mi);
    if (!a || !issOp(c.operadora)) return a;
    var o = Object.assign({}, a); o.v = net(c, a.v); if (a.regra != null) o.regra = net(c, a.regra); o.bruto = a.v;
    return o;
  }
  function grossAt(c, mi) {
    var s = sched(c);
    if (!s) return null;
    if (c.status === 'cancelado' && c.canceladoEm && mi >= idxOf(c.canceladoEm)) return null;
    var n = s.byMonth[mi], pv = c.parcelasValores || {};
    if (n) {
      var p = s.r && n <= s.N ? s.r.parcelas[n - 1] : null;
      var regra = p != null && c.valor ? c.valor * p / 100 : null;
      var ov = pv[ymOf(mi)];
      if (ov != null) return { v: ov, kind: 'p', n: n, manual: true, extra: p == null, regra: regra };
      if (regra != null) return { v: regra, kind: 'p', n: n };
      return { v: 0, kind: 'p', n: n, missing: true, extra: p == null };
    }
    if (mi >= s.vitStart && mi <= s.vitEnd) {
      var vt = vitAt(c, mi);
      return vt && vt.v > 0 ? { v: vt.v, kind: 'v', manual: vt.manual } : null;
    }
    return null;
  }

  /* ---------- corretores parceiros ---------- */
  function parc() { var P = state.regras.PARC || {}; return { nomes: P.nomes || [], regras: P.regras || {}, impostos: P.impostos || {} }; }
  function impParc(nome) { return Number(parc().impostos[nome]) || 0; }
  /** "R$ 1.921,86 → pagar R$ 1.720,06" quando o parceiro tem imposto descontado */
  function repTxt(bruto, liq, imp) { return money(bruto) + (imp ? ' → pagar ' + money(liq) : ''); }
  function parcRule(c) { return c.corretor ? (parc().regras[c.operadora] || null) : null; }
  /** Repasse ao parceiro num mês: só nas parcelas, % do valor mensal, no mesmo mês em que a parcela é recebida */
  function repasseAt(c, mi) {
    if (!c.corretor || !c.valor) return null;
    var a = grossAt(c, mi), r = parcRule(c);
    if (!a || a.kind !== 'p' || !r || a.n > r.length || !r[a.n - 1]) return null;
    var rp = c.repasses && c.repasses[ymOf(mi)];
    var v = r2(c.valor * r[a.n - 1] / 100), imp = impParc(c.corretor);
    return { v: v, liq: r2(v * (1 - imp / 100)), imp: imp, n: a.n, p: r[a.n - 1], pago: !!(rp && rp.pago) };
  }
  function corrOk(c) {
    var f = $('f-corr') ? $('f-corr').value : '';
    if (!f) return true;
    if (f === '_eu') return !c.corretor;
    return c.corretor === f;
  }
  function fillCorr() {
    var nomes = parc().nomes.slice();
    state.contratos.forEach(function (c) { if (c.corretor && nomes.indexOf(c.corretor) === -1) nomes.push(c.corretor); });
    var sel = $('f-corr'), cur = sel.value;
    while (sel.options.length > 2) sel.remove(2);
    nomes.forEach(function (n) { sel.appendChild(el('option', { value: n, text: '🤝 ' + n })); });
    sel.value = cur;
    var cs = $('c-corr'); cs.textContent = '';
    cs.appendChild(el('option', { value: '', text: 'Venda minha (sem parceiro)' }));
    nomes.forEach(function (n) { cs.appendChild(el('option', { value: n, text: n })); });
  }

  /* ---------- login ---------- */
  function showLogin() { $('app').hidden = true; $('login').hidden = false; }
  function showApp() { $('login').hidden = true; $('app').hidden = false; }
  $('login-form').addEventListener('submit', function (e) {
    e.preventDefault(); $('login-err').textContent = '';
    api('/login', { method: 'POST', body: JSON.stringify({ senha: e.target.senha.value }) }).then(function (r) {
      if (!r.ok) { $('login-err').textContent = r.error || 'Não foi possível entrar.'; return; }
      e.target.reset(); load();
    });
  });
  $('logout').addEventListener('click', function () { api('/logout', { method: 'POST' }).then(showLogin); });

  function load() {
    api('/contratos').then(function (r) {
      if (r._status === 401) { showLogin(); return; }
      state.contratos = r.contratos || [];
      state.regras = r.regras || { PJ: {}, PF: {} };
      state.operadoras = r.operadoras || [];
      showApp(); fillOps(); fillCorr(); render();
    });
  }
  function fillOps() {
    var sel = $('f-op');
    state.contratos.forEach(function (c) {
      if (c.operadora && state.operadoras.indexOf(c.operadora) === -1) state.operadoras.splice(state.operadoras.length - 1, 0, c.operadora);
    });
    if (sel.options.length > 1) return;
    state.operadoras.forEach(function (o) { sel.appendChild(el('option', { value: o, text: o })); });
    var cop = $('c-op');
    cop.appendChild(el('option', { value: '', text: '—' }));
    state.operadoras.forEach(function (o) { cop.appendChild(el('option', { value: o, text: o })); });
  }

  /* ---------- filtros ---------- */
  function filtered() {
    var q = $('q').value.trim().toLowerCase(), tipo = $('f-tipo').value, op = $('f-op').value, st = $('f-status').value;
    return state.contratos.filter(function (c) {
      if (tipo && c.tipoPessoa !== tipo) return false;
      if (op && c.operadora !== op) return false;
      if (!corrOk(c)) return false;
      if (st && !q && c.status !== st) return false;
      if (q && !matches(c, q)) return false;
      return true;
    });
  }
  function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
  function hay(c) {
    return norm([c.nome, c.operadora, c.produto, c.telefone, c.email, c.notas, c.tipoPessoa,
      (c.beneficiarios || []).map(function (b) { return b.nome; }).join(' ')].join(' '));
  }
  function matches(c, q) {
    var h = hay(c), qd = q.replace(/\D/g, '');
    return norm(q).split(/\s+/).filter(Boolean).every(function (t) { return h.indexOf(t) !== -1; }) ||
      (qd.length >= 4 && String(c.telefone || '').replace(/\D/g, '').indexOf(qd) !== -1);
  }
  /* Sugestões enquanto digita */
  var sug = $('q-sug');
  function showSug() {
    var q = $('q').value.trim();
    sug.textContent = '';
    if (q.length < 2) { sug.hidden = true; return; }
    var res = state.contratos.filter(function (c) { return matches(c, q); }).slice(0, 8);
    if (!res.length) { sug.appendChild(el('li', { class: 'sug__none', text: 'Nenhum contrato encontrado' })); sug.hidden = false; return; }
    res.forEach(function (c) {
      var li = el('li', { class: 'sug__item', tabindex: '-1' }, [
        el('span', { class: 'badge badge--' + c.tipoPessoa, text: c.tipoPessoa }),
        el('strong', { text: c.nome }),
        el('span', { class: 'sug__meta', text: [c.operadora, c.valor ? money(c.valor) + '/mês' : '', c.status === 'cancelado' ? 'cancelado' : ''].filter(Boolean).join(' · ') })
      ]);
      li.addEventListener('mousedown', function (e) { e.preventDefault(); goTo(c); });
      sug.appendChild(li);
    });
    sug.hidden = false;
  }
  function goTo(c) {
    $('q').value = c.nome;
    sug.hidden = true;
    ['f-tipo', 'f-op'].forEach(function (id) { $(id).value = ''; });
    render();
    var tr = document.querySelector('#fin-table tr[data-id="' + c.id + '"]');
    if (tr) {
      tr.scrollIntoView({ behavior: 'smooth', block: 'center' });
      tr.classList.add('is-hit');
      setTimeout(function () { tr.classList.remove('is-hit'); }, 2200);
    }
  }
  $('q').addEventListener('input', showSug);
  $('q').addEventListener('focus', showSug);
  $('q').addEventListener('blur', function () { setTimeout(function () { sug.hidden = true; }, 150); });
  $('q').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { var q = $('q').value.trim(); var f = state.contratos.filter(function (c) { return matches(c, q); }); if (f.length === 1) goTo(f[0]); else { sug.hidden = true; render(); } }
    if (e.key === 'Escape') { $('q').value = ''; sug.hidden = true; render(); }
  });
  $('q-clear').addEventListener('click', function () { $('q').value = ''; sug.hidden = true; render(); $('q').focus(); });

  function months() {
    var f = $('f-from').value, n0 = nowIdx();
    var start = f.charAt(0) === 'y' ? Number(f.slice(1)) * 12 : n0 + Number(f);
    var end = n0 + Number($('f-horizon').value) - 1;
    var out = []; for (var mi = start; mi <= end; mi++) out.push(mi); return out;
  }
  try { var savedFrom = localStorage.getItem('fr_fin_from'); if (savedFrom && Array.prototype.some.call($('f-from').options, function (o) { return o.value === savedFrom; })) $('f-from').value = savedFrom; } catch (e) { /* ok */ }
  $('f-from').addEventListener('change', function () { try { localStorage.setItem('fr_fin_from', $('f-from').value); } catch (e) { /* ok */ } });

  /* ---------- render ---------- */
  /* Botões por operadora (contagem respeita PF/PJ e situação) */
  function renderOpChips() {
    var box = $('opchips'), cur = $('f-op').value, tipo = $('f-tipo').value, st = state.view === 'rec' ? '' : $('f-status').value;
    var base = state.contratos.filter(function (c) { return (!tipo || c.tipoPessoa === tipo) && (!st || c.status === st); });
    var counts = {};
    base.forEach(function (c) { var o = c.operadora || 'Sem operadora'; counts[o] = (counts[o] || 0) + 1; });
    var ops = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || a.localeCompare(b); });
    box.textContent = '';
    function chip(val, text, n) {
      var b = el('button', { type: 'button', class: 'opchip' + (cur === val ? ' is-on' : ''), 'aria-pressed': cur === val ? 'true' : 'false' }, [text, el('span', { class: 'opchip__n', text: String(n) })]);
      b.addEventListener('click', function () {
        var sel = $('f-op');
        if (val && !Array.prototype.some.call(sel.options, function (o) { return o.value === val; })) sel.appendChild(el('option', { value: val, text: val }));
        sel.value = val; render();
      });
      box.appendChild(b);
    }
    chip('', 'Todas as operadoras', base.length);
    ops.forEach(function (o) { chip(o, o, counts[o]); });
  }

  /* ---------- abas: Previsão | Recebido no ano ---------- */
  state.view = 'prev';
  try { var sv = localStorage.getItem('fr_fin_view'); if (sv === 'rec' || sv === 'parc') state.view = sv; } catch (e) { /* ok */ }
  function applyView() {
    document.querySelectorAll('.vtabs__btn').forEach(function (b) { b.classList.toggle('is-on', b.dataset.v === state.view); b.setAttribute('aria-selected', b.dataset.v === state.view ? 'true' : 'false'); });
    document.querySelectorAll('.only-prev, .only-rec, .only-parc').forEach(function (e) { e.hidden = !e.classList.contains('only-' + state.view); });
    if (state.view !== 'prev' && $('falta')) $('falta').hidden = true;
    if (state.view === 'prev') $('warn').hidden = true;
  }
  document.querySelectorAll('.vtabs__btn').forEach(function (b) {
    b.addEventListener('click', function () {
      state.view = b.dataset.v;
      try { localStorage.setItem('fr_fin_view', state.view); } catch (e) { /* ok */ }
      applyView(); render();
    });
  });
  $('rec-year').addEventListener('input', function () { render(); });

  function recYears() {
    var ys = {}; ys[Math.floor(nowIdx() / 12)] = 1;
    state.contratos.forEach(function (c) { Object.keys(c.pagamentos || {}).forEach(function (k) { if ((c.pagamentos[k] || {}).recebido) ys[k.slice(0, 4)] = 1; }); });
    return Object.keys(ys).map(Number).sort(function (a, b) { return b - a; });
  }
  function renderRec() {
    var sel = $('rec-year');
    var ys = recYears(), cur = Number(sel.value) || Math.floor(nowIdx() / 12);
    if (sel.options.length !== ys.length) {
      sel.textContent = '';
      ys.forEach(function (y) { sel.appendChild(el('option', { value: String(y), text: 'Ano ' + y })); });
    }
    sel.value = String(ys.indexOf(cur) !== -1 ? cur : ys[0]); var Y = Number(sel.value);
    var q = $('q').value.trim(), tipo = $('f-tipo').value, op = $('f-op').value;
    var list = state.contratos.filter(function (c) { return (!tipo || c.tipoPessoa === tipo) && (!op || c.operadora === op) && corrOk(c) && (!q || matches(c, q)); });
    var ms = []; for (var m = 0; m < 12; m++) ms.push(Y * 12 + m);
    var byOp = {}, rows = [];
    var totals = ms.map(function (mi) { return { mi: mi, cp: 0, cv: 0, ct: 0, rec: 0, t: 0, p: 0, v: 0, past: true }; });
    list.forEach(function (c) {
      var row = { c: c, m: ms.map(function () { return 0; }), tot: 0 };
      ms.forEach(function (mi, i) {
        var pg = c.pagamentos && c.pagamentos[ymOf(mi)];
        if (!pg || !pg.recebido) return;
        var a = amountAt(c, mi), v = pgVal(c, pg, a);
        if (a && a.kind === 'p') totals[i].cp += v; else totals[i].cv += v;
        totals[i].ct += v; totals[i].rec += v; totals[i].t += v;
        row.m[i] += v; row.tot += v;
        var o = c.operadora || 'Sem operadora';
        byOp[o] = byOp[o] || { m: ms.map(function () { return 0; }), tot: 0, n: {} };
        byOp[o].m[i] += v; byOp[o].tot += v; byOp[o].n[c.id] = 1;
      });
      if (row.tot > 0) rows.push(row);
    });
    var total = totals.reduce(function (s, t) { return s + t.ct; }, 0);
    var tp = totals.reduce(function (s, t) { return s + t.cp; }, 0), tv = totals.reduce(function (s, t) { return s + t.cv; }, 0);
    var withData = totals.filter(function (t) { return t.ct > 0; });
    var best = withData.slice().sort(function (a, b) { return b.ct - a.ct; })[0];
    var items = [
      [money(total), 'Total recebido em ' + Y],
      [money(withData.length ? total / withData.length : 0), 'Média por mês (' + withData.length + ' meses)'],
      [best ? money(best.ct) : '—', best ? 'Melhor mês: ' + labelOf(best.mi) : 'Melhor mês'],
      [money(tp), 'Parcelas iniciais'],
      [money(tv), 'Vitalício'],
      [String(rows.length), 'Contratos que pagaram']
    ];
    var ul = $('rec-kpis'); ul.textContent = '';
    items.forEach(function (it) { ul.appendChild(el('li', null, [el('strong', { text: it[0] }), el('span', { text: it[1] })])); });
    $('rec-title').textContent = 'Recebido por mês em ' + Y + (op ? ' · ' + op : '');
    renderChart(totals, { box: $('rec-chart'), tip: $('rec-tip'), noNow: true });
    function table(tb, head, data, firstCol) {
      tb.textContent = '';
      var hr = el('tr', null, [el('th', { class: 'c-name', text: head })]);
      ms.forEach(function (mi) { hr.appendChild(el('th', { text: labelOf(mi) })); });
      hr.appendChild(el('th', { class: 'c-tot', text: 'Total' }));
      tb.appendChild(el('thead', null, [hr]));
      var body = el('tbody');
      data.forEach(function (d) {
        var tr = el('tr', null, [firstCol(d)]);
        d.m.forEach(function (v, i) {
          if (!d.c) { tr.appendChild(el('td', { class: v ? '' : 'dash', text: v ? money(v) : '—' })); return; }
          var mi = ms[i];
          var b = el('button', { type: 'button', class: 'rcell' + (v ? '' : ' rcell--empty'), title: v ? 'Clique para corrigir o valor ou desmarcar' : 'Clique para lançar um recebimento', text: v ? money(v) : '—' });
          b.addEventListener('click', function () { openPay(d.c, mi, amountAt(d.c, mi)); });
          tr.appendChild(el('td', { class: v ? '' : 'dash' }, [b]));
        });
        tr.appendChild(el('td', { class: 'c-tot', text: money(d.tot) }));
        body.appendChild(tr);
      });
      tb.appendChild(body);
      var fr = el('tr', null, [el('td', { class: 'c-name', text: 'Total' })]);
      totals.forEach(function (t) { fr.appendChild(el('td', { text: t.ct ? money(t.ct) : '—' })); });
      fr.appendChild(el('td', { class: 'c-tot', text: money(total) }));
      tb.appendChild(el('tfoot', null, [fr]));
    }
    var ops = Object.keys(byOp).map(function (o) { return { o: o, m: byOp[o].m, tot: byOp[o].tot, n: Object.keys(byOp[o].n).length }; }).sort(function (a, b) { return b.tot - a.tot; });
    table($('rec-ops'), 'Operadora', ops, function (d) {
      var b = el('button', { type: 'button', class: 'cname', text: d.o });
      b.addEventListener('click', function () { var s = $('f-op'); if (!Array.prototype.some.call(s.options, function (x) { return x.value === d.o; })) s.appendChild(el('option', { value: d.o, text: d.o })); s.value = d.o; render(); });
      return el('td', { class: 'c-name' }, [b, el('span', { class: 'cmeta', text: d.n + ' contrato(s) · ' + (total ? Math.round(d.tot / total * 100) : 0) + '% do total' })]);
    });
    rows.sort(function (a, b) { return b.tot - a.tot; });
    $('rec-ctr-n').textContent = rows.length + ' contrato(s)';
    table($('rec-ctr'), 'Contrato', rows, function (d) {
      var b = el('button', { type: 'button', class: 'cname', text: d.c.nome });
      b.addEventListener('click', function () { openContract(d.c); });
      return el('td', { class: 'c-name' }, [el('span', { class: 'badge badge--' + d.c.tipoPessoa, text: d.c.tipoPessoa }), d.c.status === 'cancelado' ? el('span', { class: 'badge badge--x', text: 'cancelado' }) : null, b, el('span', { class: 'cmeta', text: d.c.operadora })]);
    });
  }

  function render() {
    applyView();
    renderOpChips();
    if (state.view === 'rec') { renderBdays(); renderRec(); return; }
    if (state.view === 'parc') { renderBdays(); renderParc(); return; }
    var opSel = $('f-op').value;
    $('chart-title').textContent = 'Previsão de comissões por mês' + (opSel ? ' · ' + opSel : '');
    var list = filtered(), ms = months();
    var n0 = nowIdx();
    var totals = ms.map(function (mi) {
      var p = 0, v = 0, rec = 0, cp = 0, cv = 0;
      list.forEach(function (c) {
        var a = amountAt(c, mi); if (a) { if (a.kind === 'p') p += a.v; else v += a.v; }
        var pg = c.pagamentos && c.pagamentos[ymOf(mi)];
        if (pg && pg.recebido) {
          var pv = pgVal(c, pg, a);
          rec += pv;
          if (a && a.kind === 'p') cp += pv; else cv += pv;
        } else if (mi >= n0 && a) {
          if (a.kind === 'p') cp += a.v; else cv += a.v;
        }
      });
      // no gráfico: passado = recebido; mês atual/futuro = recebido + previsto ainda não recebido
      return { mi: mi, p: p, v: v, t: p + v, rec: rec, cp: cp, cv: cv, ct: cp + cv, past: mi < n0 };
    });
    renderKpis(list);
    renderBdays();
    renderChart(totals);
    renderWarn(list);
    renderTable(list, ms, totals);
  }

  function bdayInfo(iso) {
    if (!iso) return null;
    var p = iso.split('-'), y = Number(p[0]), m = Number(p[1]) - 1, d = Number(p[2]);
    var t = new Date(); t.setHours(0, 0, 0, 0);
    function occ(year) { var dd = d; if (m === 1 && d === 29 && new Date(year, 1, 29).getMonth() !== 1) dd = 28; return new Date(year, m, dd); }
    var next = occ(t.getFullYear()); if (next < t) next = occ(t.getFullYear() + 1);
    return { days: Math.round((next - t) / 86400000), age: y > 1900 ? next.getFullYear() - y : null, label: String(d).padStart(2, '0') + '/' + String(m + 1).padStart(2, '0') };
  }
  function renderBdays() {
    window.FRBenef.banner($('bday'), state.contratos.filter(function (c) { return c.status === 'ativo'; }), openContract, ' · clientes ativos');
  }

  function sumMonths(list, from, count) {
    var s = 0;
    for (var i = 0; i < count; i++) list.forEach(function (c) { var a = amountAt(c, from + i); if (a) s += a.v; });
    return s;
  }
  function renderKpis(list) {
    var n0 = nowIdx();
    var vitRec = 0;
    list.forEach(function (c) { if (c.status !== 'ativo') return; var a = amountAt(c, n0); if (a && a.kind === 'v') vitRec += a.v; });
    var recebido = 0;
    list.forEach(function (c) {
      var pg = c.pagamentos && c.pagamentos[ymOf(n0)];
      if (pg && pg.recebido) { var a = amountAt(c, n0); recebido += pgVal(c, pg, a); }
    });
    var falta = pendentesDoMes(list, n0), faltaTot = 0;
    falta.forEach(function (x) { faltaTot += x.a.v; });
    var items = [
      [money(sumMonths(list, n0, 1)), 'Previsto em ' + labelOf(n0)],
      [money(recebido), 'Recebido em ' + labelOf(n0)],
      [money(faltaTot), 'Falta receber em ' + labelOf(n0) + ' · ' + falta.length + ' contrato' + (falta.length === 1 ? '' : 's'), 'falta'],
      [money(sumMonths(list, n0 + 1, 3)), 'Próximos 3 meses'],
      [money(sumMonths(list, n0, 12)), 'Próximos 12 meses'],
      [money(vitRec), 'Vitalício recorrente / mês'],
      (function () { var t = 0; list.forEach(function (c) { var x = repasseAt(c, n0); if (x) t += x.liq; }); return t ? [money(t), 'A pagar a parceiros em ' + labelOf(n0) + ' (já sem imposto)'] : null; })(),
      [String(list.filter(function (c) { return c.status === 'ativo'; }).length), 'Contratos ativos']
    ];
    var ul = $('kpis'); ul.textContent = '';
    items.filter(Boolean).forEach(function (it) {
      var li = el('li', it[2] ? { class: 'kpi-' + it[2] } : null, [el('strong', { text: it[0] }), el('span', { text: it[1] })]);
      if (it[2] === 'falta' && falta.length) {
        li.tabIndex = 0; li.setAttribute('role', 'button'); li.title = 'Ver quem falta pagar';
        var tg = function () { var b = $('falta'); b.hidden = !b.hidden; };
        li.addEventListener('click', tg);
        li.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tg(); } });
      }
      ul.appendChild(li);
    });
    renderFalta(falta, n0, faltaTot);
  }

  /** Contratos com comissão prevista no mês e ainda não marcados como recebidos */
  function pendentesDoMes(list, mi) {
    var out = [];
    list.forEach(function (c) {
      var a = amountAt(c, mi);
      if (!a || !(a.v > 0)) return;
      var pg = c.pagamentos && c.pagamentos[ymOf(mi)];
      if (pg && pg.recebido) return;
      out.push({ c: c, a: a });
    });
    return out.sort(function (x, y) { return y.a.v - x.a.v; });
  }
  function renderFalta(falta, mi, tot) {
    var box = $('falta');
    if (!box) return;
    var aberto = !box.hidden;
    box.textContent = '';
    if (!falta.length) { box.hidden = true; return; }
    box.appendChild(el('div', { class: 'falta__head' }, [
      el('strong', { text: 'Falta receber em ' + labelOf(mi) + ': ' + money(tot) }),
      el('span', { text: 'Clique no cliente para lançar o recebimento' })
    ]));
    var ul = el('ul', { class: 'falta__list' });
    falta.forEach(function (x) {
      var b = el('button', { type: 'button' }, [
        el('span', { class: 'falta__nome', text: x.c.nome }),
        el('span', { class: 'falta__op', text: (x.c.operadora || '') + (x.a.kind === 'p' ? ' · parcela ' + x.a.n : ' · vitalício') }),
        el('strong', { text: money(x.a.v) })
      ]);
      b.addEventListener('click', function () { openPay(x.c, mi, x.a); });
      ul.appendChild(el('li', null, [b]));
    });
    box.appendChild(ul);
    box.hidden = !aberto;
  }

  function renderWarn(list) {
    var bad = list.filter(function (c) { return c.status === 'ativo' && problemOf(c); });
    var w = $('warn');
    w.hidden = !bad.length;
    if (!bad.length) return;
    w.textContent = '';
    w.appendChild(el('strong', { text: '⚠ ' + bad.length + ' contrato(s) sem previsão: ' }));
    bad.slice(0, 6).forEach(function (c, i) {
      var b = el('button', { type: 'button', class: 'cname', text: c.nome });
      b.addEventListener('click', function () { openContract(c); });
      w.appendChild(b); w.appendChild(document.createTextNode(' (' + problemOf(c) + ')' + (i < Math.min(bad.length, 6) - 1 ? ', ' : '')));
    });
    if (bad.length > 6) w.appendChild(document.createTextNode(' e mais ' + (bad.length - 6) + '.'));
  }

  /* Gráfico de colunas empilhadas: vitalício (base) + parcelas (topo) */
  function barPath(x, y, w, h, r) {
    if (h <= 0) return '';
    r = Math.min(r, h, w / 2);
    return 'M' + x + ',' + (y + h) + 'V' + (y + r) + 'Q' + x + ',' + y + ' ' + (x + r) + ',' + y + 'H' + (x + w - r) + 'Q' + (x + w) + ',' + y + ' ' + (x + w) + ',' + (y + r) + 'V' + (y + h) + 'Z';
  }
  function niceMax(v) {
    if (v <= 0) return 1000;
    var p = Math.pow(10, Math.floor(Math.log10(v))), f = v / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
  }
  function renderChart(totals, opts) {
    opts = opts || {};
    var box = opts.box || $('chart'), tipEl = opts.tip || $('tip'); box.textContent = '';
    var W = box.clientWidth || 800, H = box.clientHeight || 280, L = 64, R = 8, T = 22, B = 26;
    var max = niceMax(Math.max.apply(null, totals.map(function (t) { return t.ct; }).concat([0])));
    var s = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, preserveAspectRatio: 'none' });
    var iw = W - L - R, ih = H - T - B, band = iw / totals.length, bw = Math.max(6, Math.min(24, band * 0.55));
    var y = function (v) { return T + ih - (v / max) * ih; };
    for (var g = 0; g <= 4; g++) {
      var gv = max * g / 4, gy = y(gv);
      s.appendChild(svg('line', { x1: L, x2: W - R, y1: gy, y2: gy, class: 'gl' }));
      var tx = svg('text', { x: L - 8, y: gy + 4, 'text-anchor': 'end', class: 'ax' }); tx.textContent = moneyShort(gv); s.appendChild(tx);
    }
    var n0 = nowIdx(), maxI = -1, maxV = 0;
    totals.forEach(function (t, i) { if (t.ct > maxV) { maxV = t.ct; maxI = i; } });
    var nowPos = -1; totals.forEach(function (t, i) { if (t.mi === n0) nowPos = i; });
    if (!opts.noNow && nowPos > 0) {
      var dx = L + band * nowPos;
      s.appendChild(svg('line', { x1: dx, x2: dx, y1: T - 12, y2: T + ih, class: 'nowline' }));
      var tr1 = svg('text', { x: dx - 6, y: T - 4, 'text-anchor': 'end', class: 'ax seg' }); tr1.textContent = 'Recebido'; s.appendChild(tr1);
      var tr2 = svg('text', { x: dx + 6, y: T - 4, 'text-anchor': 'start', class: 'ax seg' }); tr2.textContent = 'Previsão'; s.appendChild(tr2);
    }
    var step = totals.length > 14 ? 2 : 1;
    totals.forEach(function (t, i) {
      var cx = L + band * i + band / 2, x = cx - bw / 2;
      var hv = (t.cv / max) * ih, hp = (t.cp / max) * ih, gap = hv > 0 && hp > 0 ? 2 : 0, op = t.past ? '1' : '0.55';
      if (hv > 0) s.appendChild(svg('path', { d: hp > 0 ? 'M' + x + ',' + (T + ih) + 'V' + (T + ih - hv) + 'H' + (x + bw) + 'V' + (T + ih) + 'Z' : barPath(x, T + ih - hv, bw, hv, 4), fill: 'var(--s-vit)', 'fill-opacity': op }));
      if (hp > 0) s.appendChild(svg('path', { d: barPath(x, T + ih - hv - gap - hp, bw, hp, 4), fill: 'var(--s-parcela)', 'fill-opacity': op }));
      if (i % step === 0) {
        var lx = svg('text', { x: cx, y: H - 8, 'text-anchor': 'middle', class: 'ax' + (t.mi === n0 ? ' now' : '') }); lx.textContent = labelOf(t.mi); s.appendChild(lx);
      }
      if (i === maxI && maxV > 0) {
        var vl = svg('text', { x: cx, y: y(t.ct) - 6, 'text-anchor': 'middle', class: 'val' }); vl.textContent = moneyShort(t.ct); s.appendChild(vl);
      }
      var hit = svg('rect', { x: L + band * i, y: T, width: band, height: ih, class: 'hit' });
      hit.addEventListener('mouseenter', function (e) { showTip(t, cx, hit, box, tipEl); });
      hit.addEventListener('mouseleave', hideTip);
      s.appendChild(hit);
    });
    box.appendChild(s);
  }
  function showTip(t, cx, hit, box, tip) {
    document.querySelectorAll('.chart .hit').forEach(function (h) { h.classList.remove('is-on'); });
    hit.classList.add('is-on');
    tip.textContent = '';
    tip.appendChild(el('strong', { text: labelOf(t.mi) + (t.past ? ' · recebido' : ' · previsão') }));
    [['p', 'Parcelas iniciais', t.cp], ['v', 'Vitalício', t.cv]].forEach(function (r) {
      tip.appendChild(el('div', { class: 'row' }, [el('span', null, [el('i', { class: 'sw sw--' + r[0] }), r[1]]), el('span', { text: money(r[2]) })]));
    });
    tip.appendChild(el('div', { class: 'row tot' }, [el('span', { text: t.past ? 'Total recebido' : 'Total previsto' }), el('span', { text: money(t.ct) })]));
    if (!t.past && t.rec) tip.appendChild(el('div', { class: 'row' }, [el('span', { text: 'Já recebido' }), el('span', { text: money(t.rec) })]));
    if (t.past && Math.abs(t.t - t.rec) > 0.01) tip.appendChild(el('div', { class: 'row' }, [el('span', { text: 'Previsto pela regra' }), el('span', { text: money(t.t) })]));
    tip.hidden = false;
    var panel = box.parentElement;
    var bx = box.offsetLeft + (cx / (box.clientWidth || 1)) * box.clientWidth;
    var left = Math.min(Math.max(bx - tip.offsetWidth / 2, 8), panel.clientWidth - tip.offsetWidth - 8);
    tip.style.left = left + 'px'; tip.style.top = (box.offsetTop + 4) + 'px';
  }
  function hideTip() {
    $('tip').hidden = true; $('rec-tip').hidden = true;
    document.querySelectorAll('.chart .hit').forEach(function (h) { h.classList.remove('is-on'); });
  }

  /* Tabela: contratos × meses */
  function renderTable(list, ms, totals) {
    var t = $('fin-table'); t.textContent = '';
    $('empty').hidden = state.contratos.length > 0;
    if (!list.length) return;
    var n0 = nowIdx();
    var head = el('tr', null, [el('th', { class: 'c-name', text: 'Cliente / contrato' })]);
    ms.forEach(function (mi) { head.appendChild(el('th', { class: mi === n0 ? 'is-now' : '', text: labelOf(mi) })); });
    t.appendChild(el('thead', null, [head]));
    var tb = el('tbody');
    list.forEach(function (c) {
      var nm = el('button', { type: 'button', class: 'cname', text: c.nome });
      nm.addEventListener('click', function () { openContract(c); });
      var r = ruleOf(c), prob = problemOf(c);
      var sc = sched(c);
      var meta = [c.operadora || 'Operadora?', c.produto].filter(Boolean).join(' · ') + ' — ' + (c.valor ? money(c.valor) + '/mês' : 'valor?') + ' · vig. ' + (c.vigencia ? brDate(c.vigencia) : '?') + (sc && isFinite(sc.vitEnd) ? ' · vitalício até ' + labelOf(sc.vitEnd) : '');
      var first = el('td', { class: 'c-name' }, [
        el('span', { class: 'badge badge--' + c.tipoPessoa, text: c.tipoPessoa }),
        c.status === 'cancelado' ? el('span', { class: 'badge badge--x', text: 'cancelado' }) : null,
        c.corretor ? el('span', { class: 'badge badge--parc', text: '🤝 ' + c.corretor }) : null,
        nm, el('span', { class: 'cmeta', text: meta }),
        c.corretor ? el('span', { class: 'cmeta', text: parcRule(c) ? 'Repasse ' + c.corretor + ': ' + parcRule(c).map(pct).join('/') + '% do mensal' : '⚠ sem regra de repasse para ' + (c.operadora || 'a operadora') }) : null,
        prob ? el('span', { class: 'cmeta', text: '⚠ ' + prob }) : (r ? el('span', { class: 'cmeta', text: 'Regra: ' + ruleText(r) }) : null)
      ]);
      var tr = el('tr', { class: c.status === 'cancelado' ? 'row-cancel' : '', 'data-id': c.id }, [first]);
      ms.forEach(function (mi) {
        var a = amountAt(c, mi), pg = c.pagamentos && c.pagamentos[ymOf(mi)], td = el('td');
        var paid = !!(pg && pg.recebido);
        var vitMonth = isVitMonth(c, mi);
        var has = !!(a || paid);
        var val = paid ? pgVal(c, pg, a) : (a ? a.v : 0);
        var wrap = el('span', { class: 'cellw' + (paid ? ' is-paid' : (mi < n0 && a && !a.missing ? ' is-late' : '')) });
        var kind = a ? el('span', { class: 'k k--' + a.kind, text: (a.kind === 'p' ? 'P' + a.n : 'V') + (a.manual ? '✎' : '') }) : null;
        var label = has ? (a && a.missing && !paid ? 'lançar valor' : money(val)) : '—';
        var amt = el('button', { type: 'button', class: 'cell' + (has ? '' : ' cell--empty'), title: 'Clique para editar: tipo do mês (P1, P2, P3, P4, Vitalício) e valor' + (a && a.manual && a.regra != null ? ' · pela regra: ' + money(a.regra) : '') }, [kind, el('span', { class: has ? '' : 'dash', text: label })]);
        (function (c, mi, td, a, paid, val) { amt.addEventListener('click', function () { cellEditor(c, mi, td, a, paid, val); }); })(c, mi, td, a, paid, val);
        wrap.appendChild(amt);
        if (has && !(a && a.missing && !paid)) {
          var chk = el('button', { type: 'button', class: 'chk' + (paid ? ' is-on' : ''), title: paid ? 'Recebido · clique para desmarcar' : 'Marcar como recebido', 'aria-label': paid ? 'Desmarcar recebido' : 'Marcar como recebido', text: paid ? '✓' : '○' });
          (function (c, mi, paid, val) { chk.addEventListener('click', function () { quickPay(c, mi, !paid, paid ? null : val); }); })(c, mi, paid, val);
          wrap.appendChild(chk);
        }
        td.appendChild(wrap);
        var rpx = repasseAt(c, mi);
        if (rpx) td.appendChild(el('span', { class: 'rep' + (rpx.pago ? ' is-pago' : ''), title: 'Repasse ao parceiro (' + pct(rpx.p) + '% do mensal)' + (rpx.pago ? ' · pago' : ''), text: '→ ' + c.corretor + ' ' + repTxt(rpx.v, rpx.liq, rpx.imp) + (rpx.pago ? ' ✓' : '') }));
        tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
    t.appendChild(tb);
    var f1 = el('tr', null, [el('td', { class: 'c-name', text: 'Total previsto' })]);
    var f2 = el('tr', null, [el('td', { class: 'c-name', text: 'Total recebido' })]);
    totals.forEach(function (x) { f1.appendChild(el('td', { text: money(x.t) })); f2.appendChild(el('td', { text: x.rec ? money(x.rec) : '—' })); });
    var foot = [f1, f2];
    if (list.some(function (c) { return c.corretor; })) {
      var f3 = el('tr', { class: 'f-rep' }, [el('td', { class: 'c-name', text: 'Repasse a parceiros' })]);
      var f4 = el('tr', { class: 'f-fica' }, [el('td', { class: 'c-name', text: 'Fica para você (previsto − repasse)' })]);
      ms.forEach(function (mi, i) {
        var rp = 0, rl = 0; list.forEach(function (c) { var x = repasseAt(c, mi); if (x) { rp += x.v; rl += x.liq; } });
        f3.appendChild(el('td', { text: rp ? money(rp) + (rl < rp - 0.004 ? ' (pagar ' + money(rl) + ')' : '') : '—' }));
        f4.appendChild(el('td', { text: money(totals[i].t - rp) }));
      });
      foot.push(f3, f4);
    }
    t.appendChild(stickFoot(el('tfoot', null, foot)));
  }

  /** Rodapé fixo com várias linhas: cada linha fica empilhada acima da seguinte */
  function stickFoot(tf) {
    var rows = tf.children, n = rows.length;
    for (var i = 0; i < n; i++) Array.prototype.forEach.call(rows[i].children, function (td) { td.style.bottom = ((n - 1 - i) * 33) + 'px'; });
    return tf;
  }

  /** Resumo de um contrato de parceiro: parcela a parcela, quanto vem da operadora, quanto vai ao parceiro e quanto fica para você */
  function resumoParc(c) {
    var s = sched(c); if (!s) return null;
    var r = ruleOf(c), rows = [], t = { op: 0, rep: 0, repPago: 0, liq: 0, liqPago: 0, sua: 0, suaRec: 0, pOp: 0, pRep: 0 };
    for (var n = 1; n <= s.total; n++) {
      var mi = s.m[n], a = amountAt(c, mi);
      if (!a || a.kind !== 'p') continue;
      var pg = c.pagamentos && c.pagamentos[ymOf(mi)], paid = !!(pg && pg.recebido);
      var op = paid ? pgVal(c, pg, a) : a.v, x = repasseAt(c, mi), rep = x ? x.v : 0, liq = x ? x.liq : 0;
      var pOp = r && n <= s.N ? r.parcelas[n - 1] : null, pRep = x ? x.p : 0;
      rows.push({ n: n, mi: mi, op: op, paid: paid, rep: rep, liq: liq, imp: x ? x.imp : 0, repPago: !!(x && x.pago), sua: op - rep, pOp: pOp, pRep: pRep });
      t.op += op; t.rep += rep; t.liq += liq; if (x && x.pago) { t.repPago += rep; t.liqPago += liq; } t.sua += op - rep; if (paid) t.suaRec += op - rep;
      if (pOp != null) t.pOp += pOp; t.pRep += pRep;
    }
    var vMi = Math.max(s.vitStart, nowIdx()), va = amountAt(c, vMi);
    var vit = va && va.kind === 'v' ? { v: va.v, desde: s.vitStart, ate: s.vitEnd } : null;
    return { rows: rows, t: t, vit: vit, r: r };
  }
  function pctTxt(p) { return p == null ? '' : pct(Math.round(p * 100) / 100) + '%'; }

  /* ---------- aba Parceiros ---------- */
  function renderParc() {
    var q = $('q').value.trim(), tipo = $('f-tipo').value, op = $('f-op').value, st = $('f-status').value;
    var list = state.contratos.filter(function (c) {
      return c.corretor && corrOk(c) && (!tipo || c.tipoPessoa === tipo) && (!op || c.operadora === op) && (!st || q || c.status === st) && (!q || matches(c, q));
    });
    var ms = months(), n0 = nowIdx(), box = $('parc-body'); box.textContent = '';
    fillRelParc();
    var mesRep = 0, mesPago = 0, prox12 = 0, sua12 = 0, vitMes = 0;
    list.forEach(function (c) {
      var x = repasseAt(c, n0); if (x) { mesRep += x.liq; if (x.pago) mesPago += x.liq; }
      for (var i = 0; i < 12; i++) {
        var y = repasseAt(c, n0 + i), a = amountAt(c, n0 + i);
        if (y && !y.pago) prox12 += y.liq;
        if (a) sua12 += a.v - (y ? y.v : 0);
      }
      var rs = resumoParc(c); if (rs && rs.vit && c.status === 'ativo') vitMes += rs.vit.v;
    });
    var atras = [];
    list.forEach(function (c) { for (var mi = n0 - 24; mi < n0; mi++) { var x = repasseAt(c, mi); if (x && !x.pago) atras.push(x.liq); } });
    var items = [
      [money(mesRep - mesPago), 'Falta pagar aos parceiros em ' + labelOf(n0) + ' (já sem imposto)' + (mesPago ? ' · já pago ' + money(mesPago) : '')],
      [money(prox12), 'Parceiros vão receber nos próximos 12 meses (já sem imposto)'],
      [money(sua12), 'Sua parte das vendas de parceiros nos próximos 12 meses'],
      [money(vitMes), 'Seu vitalício das vendas de parceiros / mês'],
      [String(list.filter(function (c) { return c.status === 'ativo'; }).length), 'Contratos de parceiros ativos']
    ];
    if (atras.length) items.splice(1, 0, [money(atras.reduce(function (a, b) { return a + b; }, 0)), 'Repasses de meses anteriores sem ✓ (' + atras.length + ')']);
    var ul = $('parc-kpis'); ul.textContent = '';
    items.forEach(function (it) { ul.appendChild(el('li', null, [el('strong', { text: it[0] }), el('span', { text: it[1] })])); });

    var nomes = [];
    list.forEach(function (c) { if (nomes.indexOf(c.corretor) === -1) nomes.push(c.corretor); });
    nomes.sort(function (a, b) { return a.localeCompare(b); });
    if (!nomes.length) {
      box.appendChild(el('p', { class: 'empty', text: 'Nenhum contrato de parceiro ainda. Abra um contrato e escolha o “Corretor parceiro” (ou marque no CRM, no lead, antes de fechar).' }));
      return;
    }
    nomes.forEach(function (nome) {
      var cs = list.filter(function (c) { return c.corretor === nome; });
      box.appendChild(resumoTable(nome, cs, n0));
      box.appendChild(mesesTable(nome, cs, ms, n0));
    });
  }

  /** Tabela 1: por contrato — comissão total, parte do parceiro, sua parte e vitalício, parcela a parcela */
  function resumoTable(nome, cs, n0) {
    var t = el('table', { class: 'fin parc resumo' });
    t.appendChild(el('thead', null, [el('tr', null, ['Contrato', 'Parcela a parcela', 'Operadora paga (parcelas)', 'Repasse ao ' + nome, 'Sua parte (parcelas)', 'Seu vitalício'].map(function (h, i) { return el('th', { class: i === 0 ? 'c-name' : '', text: h }); }))]));
    var tb = el('tbody'), T = { op: 0, rep: 0, repPago: 0, liq: 0, liqPago: 0, sua: 0, suaRec: 0, vit: 0 };
    cs.forEach(function (c) {
      var rs = resumoParc(c);
      var nm = el('button', { type: 'button', class: 'cname', text: c.nome });
      nm.addEventListener('click', function () { openContract(c); });
      var first = el('td', { class: 'c-name' }, [
        el('span', { class: 'badge badge--' + c.tipoPessoa, text: c.tipoPessoa }),
        c.status === 'cancelado' ? el('span', { class: 'badge badge--x', text: 'cancelado' }) : null,
        nm, el('span', { class: 'cmeta', text: [c.operadora || 'Operadora?', c.valor ? money(c.valor) + '/mês' : 'valor?', 'vig. ' + (c.vigencia ? brDate(c.vigencia) : '?')].join(' · ') })
      ]);
      if (!rs) { tb.appendChild(el('tr', null, [first, el('td', { colspan: '5', text: '⚠ ' + (problemOf(c) || 'sem dados') })])); return; }
      var steps = el('ol', { class: 'steps' });
      rs.rows.forEach(function (x) {
        var who = x.rep ? nome + ' ' + repTxt(x.rep, x.liq, x.imp) + (x.repPago ? ' ✓' : '') : '';
        var mine = 'você ' + (x.sua < -0.004 ? '−' + money(-x.sua) : money(Math.max(0, x.sua)));
        steps.appendChild(el('li', { class: x.mi < n0 ? 'is-past' : (x.mi === n0 ? 'is-now' : '') }, [
          el('b', { text: 'P' + x.n + ' ' + labelOf(x.mi) }),
          ' ' + (x.pOp != null ? pctTxt(x.pOp) + ' = ' : '') + money(x.op) + (x.paid ? ' ✓' : '') + ' → ',
          who ? el('span', { class: 'who-p', text: (x.pRep ? pctTxt(x.pRep) + ' ' : '') + who }) : null,
          who ? ' + ' : '',
          el('span', { class: 'who-me', text: (x.pOp != null && x.pRep != null ? pctTxt(x.pOp - x.pRep) + ' ' : '') + mine })
        ]));
      });
      if (rs.vit) steps.appendChild(el('li', null, [el('b', { text: 'Vitalício' }), ' a partir de ' + labelOf(rs.vit.desde) + ': ', el('span', { class: 'who-me', text: 'você ' + money(rs.vit.v) + '/mês' + (isFinite(rs.vit.ate) ? ' até ' + labelOf(rs.vit.ate) : '') })]));
      T.op += rs.t.op; T.rep += rs.t.rep; T.repPago += rs.t.repPago; T.liq += rs.t.liq; T.liqPago += rs.t.liqPago; T.sua += rs.t.sua; T.suaRec += rs.t.suaRec; if (rs.vit && c.status === 'ativo') T.vit += rs.vit.v;
      tb.appendChild(el('tr', { class: c.status === 'cancelado' ? 'row-cancel' : '' }, [
        first,
        el('td', { class: 'td-steps' }, [steps]),
        el('td', null, [el('strong', { text: money(rs.t.op) }), el('span', { class: 'cmeta', text: rs.t.pOp ? pctTxt(rs.t.pOp) + ' do mensal' : '' })]),
        el('td', null, [el('strong', { class: 'who-p', text: money(rs.t.rep) }), el('span', { class: 'cmeta', text: (rs.t.pRep ? pctTxt(rs.t.pRep) + ' · ' : '') + (impParc(nome) ? 'pagar ' + money(rs.t.liq) + ' (−' + pct(impParc(nome)) + '% imposto) · ' : '') + (rs.t.liq - rs.t.liqPago > 0.004 ? 'falta pagar ' + money(rs.t.liq - rs.t.liqPago) : 'tudo pago ✓') })]),
        el('td', null, [el('strong', { class: 'who-me', text: money(rs.t.sua) }), el('span', { class: 'cmeta', text: (rs.t.pOp ? pctTxt(rs.t.pOp - rs.t.pRep) + ' · ' : '') + (rs.t.sua - rs.t.suaRec > 0.004 ? 'a receber ' + money(rs.t.sua - rs.t.suaRec) : 'tudo recebido ✓') })]),
        el('td', null, rs.vit ? [el('strong', { class: 'who-me', text: money(rs.vit.v) + '/mês' }), el('span', { class: 'cmeta', text: 'de ' + labelOf(rs.vit.desde) + (isFinite(rs.vit.ate) ? ' a ' + labelOf(rs.vit.ate) + ' ≈ ' + money(rs.vit.v * (rs.vit.ate - Math.max(rs.vit.desde, n0) + 1)) + ' ainda' : ' em diante') })] : [el('span', { class: 'dash', text: '—' })])
      ]));
    });
    t.appendChild(tb);
    t.appendChild(el('tfoot', null, [el('tr', null, [
      el('td', { class: 'c-name', text: 'Total ' + nome }), el('td', { text: '' }),
      el('td', { text: money(T.op) }),
      el('td', { text: repTxt(T.rep, T.liq, impParc(nome)) + (T.liq - T.liqPago > 0.004 ? ' (falta pagar ' + money(T.liq - T.liqPago) + ')' : ' ✓') }),
      el('td', { text: money(T.sua) + (T.sua - T.suaRec > 0.004 ? ' (a receber ' + money(T.sua - T.suaRec) + ')' : '') }),
      el('td', { text: T.vit ? money(T.vit) + '/mês' : '—' })
    ])]));
    var ext = el('button', { type: 'button', class: 'btn btn--ghost', text: '📄 Extrato para o ' + nome });
    ext.addEventListener('click', function () { extratoParceiro(nome, cs); });
    return el('section', { class: 'panel panel--flush' }, [
      el('div', { class: 'panel__head panel__head--pad' }, [
        el('div', null, [el('h2', { text: '🤝 ' + nome + ' · resumo por contrato' }), el('p', { class: 'muted', text: 'Do total que a operadora paga em cada parcela: a parte roxa vai para o ' + nome + ', a verde fica para você. Depois das parcelas, o vitalício é todo seu.' })]),
        ext
      ]),
      el('div', { class: 'table-wrap fin-wrap' }, [t])
    ]);
  }

  /** Tabela 2: mês a mês — sua parte e o repasse (com ✓ de pago) */
  function mesesTable(nome, cs, ms, n0) {
    var tot = ms.map(function () { return { op: 0, rep: 0, liq: 0, pago: 0 }; });
    var t = el('table', { class: 'fin parc' });
    var head = el('tr', null, [el('th', { class: 'c-name', text: 'Contrato' })]);
    ms.forEach(function (mi) { head.appendChild(el('th', { class: mi === n0 ? 'is-now' : '', text: labelOf(mi) })); });
    t.appendChild(el('thead', null, [head]));
    var tb = el('tbody');
    cs.forEach(function (c) {
      var nm = el('button', { type: 'button', class: 'cname', text: c.nome });
      nm.addEventListener('click', function () { openContract(c); });
      var tr = el('tr', { class: c.status === 'cancelado' ? 'row-cancel' : '' }, [el('td', { class: 'c-name' }, [nm, el('span', { class: 'cmeta', text: c.operadora || '' })])]);
      ms.forEach(function (mi, i) {
        var a = amountAt(c, mi), pg = c.pagamentos && c.pagamentos[ymOf(mi)], x = repasseAt(c, mi);
        var paid = !!(pg && pg.recebido), opv = paid ? pgVal(c, pg, a) : (a ? a.v : 0);
        var td = el('td');
        if (!opv && !x) { td.appendChild(el('span', { class: 'dash', text: '—' })); tr.appendChild(td); return; }
        tot[i].op += opv;
        var sua = opv - (x ? x.v : 0);
        td.appendChild(el('span', { class: 'pv who-me' + (paid ? ' is-paid' : ''), title: 'Operadora paga ' + money(opv) + (paid ? ' (recebido)' : ' (previsto)'), text: 'Você ' + money(sua) + (paid ? ' ✓' : '') }));
        if (x) {
          tot[i].rep += x.v; tot[i].liq += x.liq; if (x.pago) tot[i].pago += x.liq;
          var b = el('button', { type: 'button', class: 'rep rep--btn' + (x.pago ? ' is-pago' : (mi < n0 ? ' is-late' : '')), title: x.pago ? 'Repasse pago · clique para desmarcar' : 'Marcar repasse como pago', text: (x.pago ? '✓ ' : '○ ') + nome + ' ' + repTxt(x.v, x.liq, x.imp) + ' (P' + x.n + ')' });
          (function (c, mi, pago) { b.addEventListener('click', function () {
            patchContract(c, { repasse: { mes: ymOf(mi), pago: !pago } }, pago ? 'Repasse desmarcado' : 'Repasse marcado como pago');
          }); })(c, mi, x.pago);
          td.appendChild(b);
        }
        tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
    t.appendChild(tb);
    var f1 = el('tr', null, [el('td', { class: 'c-name', text: 'Operadora paga' })]);
    var f2 = el('tr', { class: 'f-rep' }, [el('td', { class: 'c-name', text: 'Repasse ao ' + nome })]);
    var f3 = el('tr', { class: 'f-fica' }, [el('td', { class: 'c-name', text: 'Sua parte' })]);
    var impN = impParc(nome);
    var f2b = el('tr', { class: 'f-rep' }, [el('td', { class: 'c-name', text: 'A pagar ao ' + nome + (impN ? ' (−' + pct(impN) + '% imposto)' : '') })]);
    tot.forEach(function (x) {
      f1.appendChild(el('td', { text: x.op ? money(x.op) : '—' }));
      f2.appendChild(el('td', { text: x.rep ? money(x.rep) : '—' }));
      f2b.appendChild(el('td', { text: x.liq ? money(x.liq) + (x.pago && x.pago < x.liq - 0.004 ? ' (pago ' + money(x.pago) + ')' : (x.pago ? ' ✓' : '')) : '—' }));
      f3.appendChild(el('td', { text: x.op || x.rep ? money(x.op - x.rep) : '—' }));
    });
    t.appendChild(stickFoot(el('tfoot', null, impN ? [f1, f2, f2b, f3] : [f1, f2, f3])));
    return el('section', { class: 'panel panel--flush' }, [
      el('div', { class: 'panel__head panel__head--pad' }, [el('h2', { text: '🤝 ' + nome + ' · mês a mês' }), el('span', { class: 'muted', text: 'Clique no ○ para marcar o repasse como pago' })]),
      el('div', { class: 'table-wrap fin-wrap' }, [t])
    ]);
  }

  /* ---------- relatório do período para o parceiro (um cliente por linha, só o que foi pago) ---------- */
  (function () {
    var y = new Date().getFullYear();
    $('rp-de').value = y + '-01'; $('rp-ate').value = y + '-12';
    $('rp-go').addEventListener('click', function () {
      var nome = $('rp-nome').value, de = $('rp-de').value, ate = $('rp-ate').value;
      if (!nome) return toast('Escolha o parceiro');
      if (!de || !ate || de > ate) return toast('Confira o período');
      relatorioParceiro(nome, idxOf(de), idxOf(ate));
    });
  })();
  function fillRelParc() {
    var s = $('rp-nome'), cur = s.value, nomes = [];
    state.contratos.forEach(function (c) { if (c.corretor && nomes.indexOf(c.corretor) === -1) nomes.push(c.corretor); });
    parc().nomes.forEach(function (n) { if (nomes.indexOf(n) === -1) nomes.push(n); });
    s.textContent = '';
    nomes.forEach(function (n) { s.appendChild(el('option', { value: n, text: n })); });
    if (cur) s.value = cur;
  }
  function relatorioParceiro(nome, de, ate) {
    var imp = impParc(nome), linhas = [], T = { p: 0, b: 0, i: 0, l: 0 };
    state.contratos.forEach(function (c) {
      if (c.corretor !== nome) return;
      var L = { c: c, p: 0, b: 0, l: 0, n: [] };
      for (var mi = de; mi <= ate; mi++) {
        var x = repasseAt(c, mi);
        if (!x || !x.pago) continue;
        L.p += x.p; L.b += x.v; L.l += x.liq; L.n.push('P' + x.n);
      }
      if (L.b > 0) linhas.push(L);
    });
    if (!linhas.length) { toast('Nenhum repasse pago ao ' + nome + ' nesse período'); return; }
    linhas.sort(function (a, b) { return cli(a.c.nome).localeCompare(cli(b.c.nome)); });
    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]; }); }
    function cli(n) { return String(n).replace(/\s*\((mario|mário|aldo)\)\s*/ig, ' ').trim(); }
    function mes(i) { return MESES[i % 12] + '/' + Math.floor(i / 12); }
    var rows = linhas.map(function (L) {
      T.p += L.p; T.b += L.b; T.l += L.l;
      return '<tr><td>' + esc(cli(L.c.nome)) + '</td><td>' + esc(L.c.operadora) + '</td><td class="n">' + esc(pct(Math.round(L.p * 100) / 100)) + '%</td><td class="n">' + esc(money(L.c.valor)) + '</td><td class="n">' + esc(money(L.b)) + '</td><td class="n">' + (imp ? '−' + esc(money(L.b - L.l)) : '—') + '</td><td class="n v">' + esc(money(L.l)) + '</td></tr>';
    }).join('');
    T.i = T.b - T.l;
    var periodo = de === ate ? mes(de) : mes(de) + ' a ' + mes(ate);
    var html = '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Comissões recebidas · ' + esc(nome) + ' · ' + esc(periodo) + '</title><style>' +
      'body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1B2B4B;margin:32px;max-width:900px}h1{font-size:22px;margin:0 0 4px}p{color:#5B6B85;margin:0 0 18px}' +
      '.k{display:flex;gap:12px;margin:0 0 20px}.k div{border:1px solid #DCE3EE;border-radius:12px;padding:10px 14px;flex:1}.k b{display:block;font-size:20px}.k .main{border-color:#1E7B45;background:#F1FAF4}' +
      'table{border-collapse:collapse;width:100%;font-size:13px}th,td{text-align:left;padding:8px;border-bottom:1px solid #E7ECF3}th{background:#F3F6FB;font-size:11px;text-transform:uppercase;letter-spacing:.04em}.n{text-align:right;white-space:nowrap}td.v{font-weight:800;color:#1E7B45}tfoot td{font-weight:800;background:#F3F6FB;border-top:2px solid #DCE3EE}' +
      '.ass{margin-top:48px;display:flex;gap:48px}.ass div{flex:1;border-top:1px solid #1B2B4B;padding-top:6px;font-size:12px;color:#5B6B85}' +
      'button{margin-top:18px;padding:9px 16px;border-radius:10px;border:0;background:#1F3B73;color:#fff;font-weight:700;cursor:pointer}@media print{button{display:none}body{margin:12mm}}</style></head><body>' +
      '<h1>Comissões recebidas · ' + esc(nome) + '</h1><p>Futura Rio Corretora · período: <b>' + esc(periodo) + '</b> · emitido em ' + esc(new Date().toLocaleDateString('pt-BR')) + '. Valores pagos ao corretor parceiro' + (imp ? ', já descontado o imposto de ' + esc(pct(imp)) + '%' : '') + '.</p>' +
      '<div class="k"><div><b>' + linhas.length + '</b>Clientes</div><div><b>' + esc(money(T.b)) + '</b>Valor das vendas (comissão bruta)</div>' + (imp ? '<div><b>−' + esc(money(T.i)) + '</b>Imposto (' + esc(pct(imp)) + '%)</div>' : '') + '<div class="main"><b>' + esc(money(T.l)) + '</b>Total recebido (líquido)</div></div>' +
      '<table><thead><tr><th>Cliente</th><th>Operadora</th><th class="n">% recebido</th><th class="n">Mensalidade</th><th class="n">Valor da venda</th><th class="n">Imposto' + (imp ? ' (' + esc(pct(imp)) + '%)' : '') + '</th><th class="n">Recebido líquido</th></tr></thead><tbody>' + rows + '</tbody>' +
      '<tfoot><tr><td colspan="4">Total</td><td class="n">' + esc(money(T.b)) + '</td><td class="n">' + (imp ? '−' + esc(money(T.i)) : '—') + '</td><td class="n">' + esc(money(T.l)) + '</td></tr></tfoot></table>' +
      '<p style="margin-top:14px;font-size:12px">% recebido = soma das parcelas de comissão pagas no período sobre a mensalidade do contrato.</p>' +
      '<div class="ass"><div>Futura Rio Corretora</div><div>' + esc(nome) + '</div></div>' +
      '<button onclick="window.print()">Imprimir / salvar PDF</button></body></html>';
    var w = window.open('', '_blank');
    if (!w) { toast('Libere pop-ups para abrir o relatório'); return; }
    w.document.open(); w.document.write(html); w.document.close();
    setTimeout(function () { try { w.focus(); w.print(); } catch (e) { /* ok */ } }, 400);
  }

  /** Extrato para enviar ao parceiro: só o que ele recebe (sem os valores da corretora) */
  function extratoParceiro(nome, cs) {
    var n0 = nowIdx(), linhas = [], pago = 0, falta = 0, futuro = {};
    cs.forEach(function (c) {
      var rs = resumoParc(c); if (!rs) return;
      rs.rows.forEach(function (x) {
        if (!x.rep) return;
        linhas.push({ c: c, x: x });
        if (x.repPago) pago += x.liq; else { falta += x.liq; futuro[x.mi] = (futuro[x.mi] || 0) + x.liq; }
      });
    });
    linhas.sort(function (a, b) { return a.x.mi - b.x.mi || a.c.nome.localeCompare(b.c.nome); });
    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]; }); }
    function cli(n) { return String(n).replace(/\s*\((mario|mário|aldo)\)\s*/ig, ' ').trim(); }
    var rows = linhas.map(function (l) {
      return '<tr class="' + (l.x.repPago ? 'ok' : '') + '"><td>' + esc(labelOf(l.x.mi)) + '</td><td>' + esc(cli(l.c.nome)) + '</td><td>' + esc(l.c.operadora) + '</td><td>P' + l.x.n + '</td><td>' + esc(pctTxt(l.x.pRep)) + ' de ' + esc(money(l.c.valor)) + '</td><td>' + esc(money(l.x.rep)) + '</td><td>' + (l.x.imp ? '−' + esc(money(l.x.rep - l.x.liq)) : '—') + '</td><td class="v">' + esc(money(l.x.liq)) + '</td><td>' + (l.x.repPago ? 'Pago ✓' : (l.x.mi < n0 ? 'A pagar (atrasado)' : 'A pagar')) + '</td></tr>';
    }).join('');
    var prox = Object.keys(futuro).map(Number).sort(function (a, b) { return a - b; }).map(function (mi) { return '<li><b>' + esc(labelOf(mi)) + ':</b> ' + esc(money(futuro[mi])) + '</li>'; }).join('');
    var html = '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Extrato de comissões · ' + esc(nome) + '</title><style>' +
      'body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1B2B4B;margin:32px;max-width:900px}h1{font-size:22px;margin:0 0 4px}p{color:#5B6B85;margin:0 0 18px}' +
      '.k{display:flex;gap:12px;margin:0 0 18px}.k div{border:1px solid #DCE3EE;border-radius:12px;padding:10px 14px;flex:1}.k b{display:block;font-size:20px}' +
      'table{border-collapse:collapse;width:100%;font-size:13px}th,td{text-align:left;padding:7px 8px;border-bottom:1px solid #E7ECF3}th{background:#F3F6FB;font-size:11px;text-transform:uppercase;letter-spacing:.04em}td.v{font-weight:700;white-space:nowrap}tr.ok td{color:#1E7B45}' +
      'ul{padding-left:18px}button{margin-top:18px;padding:9px 16px;border-radius:10px;border:0;background:#1F3B73;color:#fff;font-weight:700;cursor:pointer}@media print{button{display:none}body{margin:12mm}}</style></head><body>' +
      '<h1>Extrato de comissões · ' + esc(nome) + '</h1><p>Futura Rio Corretora · emitido em ' + esc(new Date().toLocaleDateString('pt-BR')) + '. O repasse é pago no mesmo mês em que a operadora paga a parcela' + (impParc(nome) ? ', já descontado o imposto de ' + esc(pct(impParc(nome))) + '%' : '') + '.</p>' +
      '<div class="k"><div><b>' + esc(money(pago)) + '</b>Já pago</div><div><b>' + esc(money(falta)) + '</b>A receber</div><div><b>' + linhas.length + '</b>Parcelas</div></div>' +
      (prox ? '<h3>Previsão do que você vai receber</h3><ul>' + prox + '</ul>' : '') +
      '<h3>Parcela a parcela</h3><table><thead><tr><th>Mês</th><th>Cliente</th><th>Operadora</th><th>Parcela</th><th>Regra</th><th>Valor da venda</th><th>Imposto' + (impParc(nome) ? ' (' + esc(pct(impParc(nome))) + '%)' : '') + '</th><th>A receber</th><th>Situação</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<button onclick="window.print()">Imprimir / salvar PDF</button></body></html>';
    var w = window.open('', '_blank');
    if (!w) { toast('Libere pop-ups para abrir o extrato'); return; }
    w.document.open(); w.document.write(html); w.document.close();
  }

  /* ---------- edição na célula ---------- */
  /** Mês está na fase de vitalício (depois da última parcela, contrato ativo naquele mês)? */
  function isVitMonth(c, mi) {
    var s = sched(c);
    if (!s || mi < s.vitStart || mi > s.vitEnd || s.byMonth[mi]) return false;
    if (c.status === 'cancelado' && c.canceladoEm && mi >= idxOf(c.canceladoEm)) return false;
    return true;
  }
  function patchContract(c, body, msg) {
    return api('/contratos/' + c.id, { method: 'PATCH', body: JSON.stringify(body) }).then(function (r) {
      if (r._status === 401) { showLogin(); return; }
      if (!r.ok) { toast(r.error || 'Erro ao salvar'); render(); return; }
      Object.assign(c, r.contrato); render(); if (msg) toast(msg);
    });
  }
  function quickPay(c, mi, recebido, valor) {
    patchContract(c, { pagamento: { mes: ymOf(mi), recebido: recebido, valor: valor != null ? gross(c, valor) : '' } }, recebido ? 'Marcado como recebido' : 'Recebimento desmarcado');
  }
  /**
   * Editor da célula: escolhe o que é este mês (P1, P2, P3, P4…, Vitalício ou Nada) e o valor.
   * Parcela: valor só deste mês (vazio = regra). P1 = muda a vigência. Vitalício: valor vale deste mês em diante.
   */
  function cellEditor(c, mi, td, a, paid, current) {
    var s = sched(c), ym = ymOf(mi);
    var maxP = Math.max(4, s ? s.total + 1 : 1);
    var cur = a ? (a.kind === 'p' ? 'P' + a.n : 'V') : (isVitMonth(c, mi) ? 'V' : (!s || mi < idxOf(c.vigencia) ? 'P1' : ''));
    if (!a && s && cur === '' && mi > idxOf(c.vigencia) && mi < s.vitStart) {
      var nxt = 1; Object.keys(s.m).forEach(function (k) { if (s.m[k] < mi && Number(k) >= nxt) nxt = Number(k) + 1; });
      cur = 'P' + nxt;
    }
    td.textContent = '';
    var box = el('div', { class: 'ced' });
    var sel = el('select', { class: 'ced__tipo', 'aria-label': 'O que é este mês' });
    for (var i = 1; i <= maxP; i++) sel.appendChild(el('option', { value: 'P' + i, text: 'P' + i }));
    sel.appendChild(el('option', { value: 'V', text: 'Vitalício' }));
    sel.appendChild(el('option', { value: '', text: 'Nada' }));
    sel.value = cur;
    var inp = el('input', { class: 'cell-input', inputmode: 'decimal', placeholder: 'R$', value: (a || paid) && current ? Number(current).toFixed(2).replace('.', ',') : '', 'aria-label': 'Valor de ' + labelOf(mi) });
    var ok = el('button', { type: 'button', class: 'ced__ok', title: 'Salvar (Enter)', text: 'OK' });
    var hint = el('small', { class: 'cell-hint' });
    function upHint() {
      var t = sel.value;
      hint.textContent = t === 'P1' ? 'P1 = vigência; as parcelas seguintes acompanham' : t.charAt(0) === 'P' ? 'Valor só de ' + labelOf(mi) + ' · vazio = regra' : t === 'V' ? 'Vale de ' + labelOf(mi) + ' em diante' : 'Remove a parcela deste mês';
      inp.disabled = t === '';
    }
    var typed = false;
    inp.addEventListener('input', function () { typed = true; });
    sel.addEventListener('change', function () {
      if (!typed && sel.value !== cur) inp.value = '';
      upHint();
      if (sel.value === '') ok.focus(); else inp.focus();
    });
    box.appendChild(el('div', { class: 'ced__row' }, [sel, inp, ok]));
    box.appendChild(hint);
    td.appendChild(box);
    upHint();
    inp.focus(); inp.select();
    var done = false;
    function finish(save) {
      if (done) return; done = true;
      if (!save) { render(); return; }
      var t = sel.value, raw = inp.value.trim(), vNet = raw ? parseBRL(raw) : null, v = gross(c, vNet), body = {}, msg = '';
      var wasN = a && a.kind === 'p' ? a.n : null;
      if (t.charAt(0) === 'P') {
        var n = Number(t.slice(1));
        if (n === 1) body.vigencia = ym + '-01';
        else body.parcelaMes = { n: n, mes: ym };
        var p = s && s.r && n <= s.N ? s.r.parcelas[n - 1] : null, regra = p != null && c.valor ? c.valor * p / 100 : null;
        if (v == null || (regra != null && Math.abs(v - regra) < 0.005)) { if (c.parcelasValores && c.parcelasValores[ym] != null) body.parcelaValor = { mes: ym, valor: null }; }
        else body.parcelaValor = { mes: ym, valor: v };
        if (paid && v != null) body.pagamento = { mes: ym, recebido: true, valor: v };
        msg = 'P' + n + ' em ' + labelOf(mi) + (vNet != null ? ': ' + money(vNet) : '');
      } else if (t === 'V') {
        if (wasN === 1) { toast('Para mudar a P1, coloque P1 no mês certo.'); render(); return; }
        var pmx = c.parcelasMeses || {};
        if (wasN && !pmx[wasN]) {
          // parcela encadeada pela vigência: para este mês virar vitalício, as parcelas precisam começar antes
          var shift = s.total - wasN + 1, nv = idxOf(c.vigencia) - shift;
          var lst = []; for (var k = 1; k <= s.total; k++) lst.push('P' + k + ' ' + labelOf(nv + k - 1));
          if (!window.confirm('Para ' + labelOf(mi) + ' virar vitalício, a vigência (P1) passa para ' + labelOf(nv) + ':\n' + lst.join(' · ') + '\n\nConfirmar?')) { render(); return; }
          body.vigencia = ymOf(nv) + '-01';
        } else if (wasN) body.parcelaMes = { n: wasN, mes: null };
        if (c.parcelasValores && c.parcelasValores[ym] != null) body.parcelaValor = { mes: ym, valor: null };
        var vt = vitAt(c, mi);
        if (v != null && !(vt && Math.abs(vt.v - v) < 0.005)) {
          var adj = (c.vitalicioAjustes || []).filter(function (x) { return x.desde !== ym; });
          adj.push({ desde: ym, valor: v });
          body.vitalicioAjustes = adj;
        }
        if (paid && v != null) body.pagamento = { mes: ym, recebido: true, valor: v };
        msg = 'Vitalício' + (vNet != null ? ' ' + money(vNet) : '') + ' a partir de ' + labelOf(mi);
      } else {
        if (wasN === 1) { toast('A P1 não pode ficar vazia: coloque P1 no mês certo.'); render(); return; }
        if (wasN && !(c.parcelasMeses || {})[wasN]) { toast('A P' + wasN + ' segue a vigência: para tirá-la daqui, coloque a P' + wasN + ' (ou a P1) no mês certo.'); render(); return; }
        if (wasN) body.parcelaMes = { n: wasN, mes: null };
        if (c.parcelasValores && c.parcelasValores[ym] != null) body.parcelaValor = { mes: ym, valor: null };
        msg = 'Parcela removida de ' + labelOf(mi);
      }
      if (!Object.keys(body).length) { render(); return; }
      patchContract(c, body, msg);
    }
    ok.addEventListener('click', function () { finish(true); });
    [sel, inp].forEach(function (x) {
      x.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); finish(true); }
        else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      });
    });
    td.addEventListener('focusout', function (e) { setTimeout(function () { if (!td.contains(document.activeElement)) finish(true); }, 0); });
  }

  /* ---------- recebimento ---------- */
  var pdlg = $('p-dialog');
  function openPay(c, mi, a) {
    state.pay = { c: c, mi: mi };
    var pg = c.pagamentos && c.pagamentos[ymOf(mi)];
    $('p-sub').textContent = c.nome + ' · ' + labelOf(mi) + (a ? ' · previsto ' + money(a.v) + (a.kind === 'p' ? ' (parcela ' + a.n + ')' : ' (vitalício)') : '');
    var paid = !!(pg && pg.recebido);
    var cur = paid ? pgVal(c, pg, a) : null;
    $('p-form').elements.valor.value = cur != null ? Number(cur).toFixed(2).replace('.', ',') : '';
    $('p-title').textContent = paid ? 'Recebido em ' + labelOf(mi) : 'Lançar recebimento';
    $('p-undo').hidden = !paid;
    $('p-undo').textContent = 'Não recebi (desmarcar)';
    $('p-ok').textContent = paid ? 'Salvar valor' : 'Marcar como recebido';
    var isV = a && a.kind === 'v';
    $('p-vit-wrap').hidden = !isV;
    $('p-vit').checked = false;
    $('p-vit-label').textContent = 'Usar este valor como novo vitalício a partir de ' + labelOf(mi);
    openDlg(pdlg);
  }
  function savePay(recebido) {
    var p = state.pay; if (!p) return;
    var raw = $('p-form').elements.valor.value.trim();
    var v = raw ? gross(p.c, parseBRL(raw)) : '';
    var body = { pagamento: { mes: ymOf(p.mi), recebido: recebido, valor: v } };
    if (recebido && v !== '' && !$('p-vit-wrap').hidden && $('p-vit').checked) {
      var adj = (p.c.vitalicioAjustes || []).filter(function (x) { return x.desde !== ymOf(p.mi); });
      adj.push({ desde: ymOf(p.mi), valor: v });
      body.vitalicioAjustes = adj;
    }
    api('/contratos/' + p.c.id, { method: 'PATCH', body: JSON.stringify(body) }).then(function (r) {
      if (r._status === 401) { closeDlg(pdlg); showLogin(); return; }
      if (!r.ok) return toast(r.error || 'Erro ao salvar');
      Object.assign(p.c, r.contrato); closeDlg(pdlg); render();
      toast(recebido ? 'Recebimento salvo' : 'Recebimento desmarcado');
    });
  }
  $('p-form').addEventListener('submit', function (e) { e.preventDefault(); savePay(true); });
  $('p-undo').addEventListener('click', function () { savePay(false); });

  /* ---------- contrato ---------- */
  var cdlg = $('c-dialog'), cform = $('c-form');
  function openContract(c) {
    state.current = c || null;
    $('c-title').textContent = c ? c.nome : 'Novo contrato';
    $('c-sub').textContent = c ? (c.leadId ? 'Copiado do CRM em ' : 'Cadastrado em ') + new Date(c.criadoEm).toLocaleDateString('pt-BR') : 'Use para contratos antigos ou fechados fora do site.';
    var f = cform.elements;
    ['nome', 'telefone', 'email', 'aniversario', 'produto', 'vidas', 'vigencia', 'canceladoEm', 'notas'].forEach(function (k) { f[k].value = (c && c[k]) || ''; });
    f.tipoPessoa.value = (c && c.tipoPessoa) || 'PJ';
    if (c && c.corretor && !Array.prototype.some.call(f.corretor.options, function (o) { return o.value === c.corretor; })) f.corretor.appendChild(el('option', { value: c.corretor, text: c.corretor }));
    f.corretor.value = (c && c.corretor) || '';
    state.benefEd = window.FRBenef.editor($('c-benef'), (c && c.beneficiarios) || []);
    vitEditor((c && c.vitalicioAjustes) || []);
    $('c-vit-ate').value = (c && c.vitalicioAte) || '';
    if (c && c.operadora && !Array.prototype.some.call(f.operadora.options, function (o) { return o.value === c.operadora; })) {
      f.operadora.appendChild(el('option', { value: c.operadora, text: c.operadora }));
    }
    f.operadora.value = (c && c.operadora) || '';
    f.valor.value = c && c.valor ? String(c.valor.toFixed(2)).replace('.', ',') : '';
    f.status.value = (c && c.status) || 'ativo';
    $('c-del').hidden = !c;
    $('c-err').textContent = '';
    preview();
    openDlg(cdlg);
  }
  function formContract() {
    var f = cform.elements;
    return { nome: f.nome.value.trim(), telefone: f.telefone.value.trim(), email: f.email.value.trim(), aniversario: f.aniversario.value, tipoPessoa: f.tipoPessoa.value, operadora: f.operadora.value, corretor: f.corretor.value,
      produto: f.produto.value.trim(), vidas: f.vidas.value.trim(), valor: parseBRL(f.valor.value), vigencia: f.vigencia.value,
      beneficiarios: state.benefEd ? state.benefEd.get() : [],
      vitalicioAjustes: vitGet(),
      vitalicioAte: $('c-vit-ate').value,
      status: f.status.value, canceladoEm: f.status.value === 'cancelado' ? f.canceladoEm.value : '', notas: f.notas.value };
  }
  function preview() {
    var d = formContract(), box = $('c-preview'); box.textContent = '';
    var pr = d.corretor ? (parc().regras[d.operadora] || null) : null;
    $('c-corr-rule').textContent = !d.corretor ? '' : (!d.operadora ? 'Escolha a operadora para ver o repasse.' : (pr ? 'Repasse ao ' + d.corretor + ': ' + pr.map(pct).join('/') + '% do valor mensal (' + pct(pr.reduce(function (a, b) { return a + b; }, 0)) + '% no total), no mesmo mês em que você recebe cada parcela.' : '⚠ Sem regra de repasse para ' + d.operadora + '. Cadastre em Regras de comissão › Parceiros.'));
    var r = (state.regras[d.tipoPessoa] || {})[d.operadora];
    if (!d.operadora) return;
    if (!r && !(d.vitalicioAjustes || []).length) { box.appendChild(el('span', { text: '⚠ Não há regra de comissão para ' + d.operadora + ' ' + d.tipoPessoa + '. Cadastre em “Regras de comissão” ou lance o vitalício abaixo.' })); return; }
    r = r || { parcelas: [], vitalicio: 0 };
    if (!d.valor || !d.vigencia) { box.appendChild(el('span', { text: 'Regra: ' + ruleText(r) + '. Preencha valor e vigência para ver a previsão.' })); return; }
    var start = idxOf(d.vigencia), ol = el('ol');
    var tmp = Object.assign({}, state.current || {}, d);
    var s0 = Math.max(start, nowIdx() - 1);
    for (var k = 0; k < 8; k++) {
      var mi = s0 + k, i = mi - start, a = amountAt(tmp, mi);
      var rx = repasseAt(tmp, mi);
      ol.appendChild(el('li', { text: labelOf(mi) + ': ' + (a ? money(a.v) + (a.kind === 'p' ? (a.manual ? (a.extra ? ' (P' + a.n + ' extra)' : ' (parcela editada)') : ' (' + pct(r.parcelas[i]) + '%)') : (a.manual ? ' (vitalício editado)' : ' (vitalício ' + pct(r.vitalicio) + '%)')) : '—') + (rx ? ' · repasse ' + d.corretor + ' ' + repTxt(rx.v, rx.liq, rx.imp) : '') }));
    }
    box.appendChild(el('strong', { text: 'Previsão de recebimento' }));
    box.appendChild(ol);
  }
  /* Editor das alterações de valor do vitalício */
  function vitRuleText() {
    var f = cform.elements, r = (state.regras[f.tipoPessoa.value] || {})[f.operadora.value], v = parseBRL(f.valor.value);
    var iss = issOp(f.operadora.value), issTxt = iss ? ' Valores líquidos (já descontado ISS de ' + pct(iss) + '%).' : '';
    if (!r || !r.vitalicio) return 'Pela regra: sem vitalício para esta operadora/tipo. Você pode lançar um valor abaixo.' + issTxt;
    return 'Pela regra: ' + pct(r.vitalicio) + '% de ' + money(v) + ' = ' + money(net({ operadora: f.operadora.value }, v * r.vitalicio / 100)) + '/mês (depois das parcelas).' + issTxt;
  }
  function vitRow(a) {
    var m = el('input', { type: 'month', 'aria-label': 'A partir de', value: (a && a.desde) || ymOf(nowIdx()) });
    var fop = { operadora: cform.elements.operadora.value };
    var v = el('input', { inputmode: 'decimal', 'aria-label': 'Valor do vitalício', placeholder: 'R$ 0,00', value: a && a.valor != null ? String(Number(net(fop, a.valor)).toFixed(2)).replace('.', ',') : '' });
    var rm = el('button', { type: 'button', class: 'benef__rm', 'aria-label': 'Remover alteração', text: '×' });
    var row = el('div', { class: 'vit__row' }, [el('span', { class: 'vit__lbl', text: 'A partir de' }), m, el('span', { class: 'vit__lbl', text: 'R$' }), v, rm]);
    rm.addEventListener('click', function () { row.remove(); preview(); });
    $('c-vit-rows').appendChild(row);
    return v;
  }
  function vitEditor(list) {
    $('c-vit-rows').textContent = '';
    list.forEach(vitRow);
    $('c-vit-rule').textContent = vitRuleText();
  }
  function vitGet() {
    return Array.prototype.map.call($('c-vit-rows').children, function (r) {
      var i = r.querySelectorAll('input');
      return { desde: i[0].value, valor: gross({ operadora: cform.elements.operadora.value }, parseBRL(i[1].value)) };
    }).filter(function (a) { return /^\d{4}-\d{2}$/.test(a.desde) && a.valor > 0; });
  }
  $('c-vit-add').addEventListener('click', function () { vitRow(null).focus(); });

  cform.addEventListener('input', function () { $('c-vit-rule').textContent = vitRuleText(); });
  cform.addEventListener('input', preview);
  cform.addEventListener('change', preview);
  cform.addEventListener('submit', function (e) {
    e.preventDefault();
    var d = formContract();
    if (d.nome.length < 2) { $('c-err').textContent = 'Informe o nome do cliente.'; return; }
    var c = state.current;
    api(c ? '/contratos/' + c.id : '/contratos', { method: c ? 'PATCH' : 'POST', body: JSON.stringify(d) }).then(function (r) {
      if (r._status === 401) { closeDlg(cdlg); showLogin(); return; }
      if (!r.ok) { $('c-err').textContent = r.error || 'Erro ao salvar'; return; }
      if (c) Object.assign(c, r.contrato); else state.contratos.unshift(r.contrato);
      closeDlg(cdlg); render(); toast('Contrato salvo');
    });
  });
  $('c-del').addEventListener('click', function () {
    var c = state.current; if (!c) return;
    if (!confirm('Excluir o contrato de ' + c.nome + ' do Negócio Fechado? O lead continua no CRM.')) return;
    api('/contratos/' + c.id, { method: 'DELETE' }).then(function (r) {
      if (!r.ok) return toast(r.error || 'Erro ao excluir');
      state.contratos = state.contratos.filter(function (x) { return x.id !== c.id; });
      closeDlg(cdlg); render(); toast('Contrato excluído');
    });
  });
  $('new-contract').addEventListener('click', function () { openContract(null); });

  /* ---------- regras ---------- */
  var rdlg = $('r-dialog'), draft = null;
  function renderRules() {
    document.querySelectorAll('[data-rt]').forEach(function (b) { b.classList.toggle('is-active', b.dataset.rt === state.rulesTab); });
    var tb = $('r-body'); tb.textContent = '';
    var isP = state.rulesTab === 'PARC', hd = $('r-head'); hd.textContent = '';
    $('r-parc').hidden = !isP;
    hd.appendChild(el('tr', null, (isP ? ['Operadora', 'Repasse ao parceiro por parcela (%)', 'Total'] : ['Operadora', 'Parcelas (%)', 'Vitalício (%)', 'Meses de vitalício', 'ISS retido (%)']).map(function (h) { return el('th', { text: h }); })));
    if (isP) {
      draft.PARC = draft.PARC || { nomes: [], regras: {} };
      var ni = $('r-parc-nomes'); ni.value = draft.PARC.nomes.join(', ');
      draft.PARC.impostos = draft.PARC.impostos || {};
      var impBox = $('r-parc-imp');
      function impRows() {
        impBox.textContent = '';
        draft.PARC.nomes.forEach(function (n) {
          var ii = el('input', { value: draft.PARC.impostos[n] ? String(draft.PARC.impostos[n]).replace('.', ',') : '', placeholder: '0', inputmode: 'decimal', 'aria-label': 'Imposto descontado de ' + n });
          ii.addEventListener('change', function () { var x = parseFloat(ii.value.replace(',', '.')) || 0; if (x > 0) draft.PARC.impostos[n] = x; else delete draft.PARC.impostos[n]; });
          impBox.appendChild(el('label', null, ['Imposto descontado do ' + n + ' (%)', ii]));
        });
      }
      impRows();
      ni.onchange = function () { draft.PARC.nomes = ni.value.split(',').map(function (x) { return x.trim(); }).filter(Boolean); impRows(); };
      var opsP = state.operadoras.slice();
      Object.keys(draft.PARC.regras).forEach(function (o) { if (opsP.indexOf(o) === -1) opsP.push(o); });
      opsP.forEach(function (op) {
        var arr = draft.PARC.regras[op] || [];
        var ip = el('input', { value: arr.map(pct).join('; '), placeholder: 'ex.: 100; 50; 30', 'aria-label': 'Repasse ' + op });
        var tt = el('td', { text: arr.length ? pct(arr.reduce(function (a, b) { return a + b; }, 0)) + '%' : '—' });
        ip.addEventListener('change', function () {
          var parc2 = ip.value.split(ip.value.indexOf(';') !== -1 ? /\s*;\s*/ : /[,\s]+/).map(function (x) { return parseFloat(x.replace(',', '.')); }).filter(function (n) { return isFinite(n) && n >= 0; });
          if (parc2.length) draft.PARC.regras[op] = parc2; else delete draft.PARC.regras[op];
          tt.textContent = parc2.length ? pct(parc2.reduce(function (a, b) { return a + b; }, 0)) + '%' : '—';
        });
        tb.appendChild(el('tr', null, [el('td', { text: op }), el('td', null, [ip]), tt]));
      });
      return;
    }
    var ops = state.operadoras.slice();
    Object.keys(draft[state.rulesTab]).concat(Object.keys(draft.ISS || {})).forEach(function (o) { if (ops.indexOf(o) === -1) ops.push(o); });
    ops.forEach(function (op) {
      var r = draft[state.rulesTab][op] || { parcelas: [], vitalicio: 0 };
      var ip = el('input', { value: r.parcelas.map(pct).join('; '), placeholder: 'ex.: 100, 100, 100', 'aria-label': 'Parcelas ' + op });
      var iv = el('input', { value: r.vitalicio ? String(r.vitalicio).replace('.', ',') : '', placeholder: '0', inputmode: 'decimal', 'aria-label': 'Vitalício ' + op });
      var im = el('input', { value: r.vitalicioMeses ? String(r.vitalicioMeses) : '', placeholder: 'sempre', inputmode: 'numeric', 'aria-label': 'Meses de vitalício ' + op });
      draft.ISS = draft.ISS || {};
      var ii = el('input', { value: draft.ISS[op] ? String(draft.ISS[op]).replace('.', ',') : '', placeholder: '0', inputmode: 'decimal', 'aria-label': 'ISS retido ' + op, title: 'ISS que a operadora já desconta na fonte (vale para PF e PJ). Deixe vazio quando você paga o ISS por DARF.' });
      ii.addEventListener('change', function () { var x = parseFloat(ii.value.replace(',', '.')) || 0; if (x > 0) draft.ISS[op] = x; else delete draft.ISS[op]; });
      function upd() {
        var parc = ip.value.split(ip.value.indexOf(';') !== -1 ? /\s*;\s*/ : /[,\s]+/).map(function (x) { return parseFloat(x.replace(',', '.')); }).filter(function (n) { return isFinite(n) && n >= 0; });
        var vit = parseFloat(iv.value.replace(',', '.')) || 0;
        var mes = parseInt(im.value, 10) || 0;
        if (parc.length || vit) draft[state.rulesTab][op] = { parcelas: parc, vitalicio: vit, vitalicioMeses: mes };
        else delete draft[state.rulesTab][op];
      }
      ip.addEventListener('change', upd); iv.addEventListener('change', upd); im.addEventListener('change', upd);
      tb.appendChild(el('tr', null, [el('td', { text: op }), el('td', null, [ip]), el('td', null, [iv]), el('td', null, [im]), el('td', null, [ii])]));
    });
  }
  $('open-rules').addEventListener('click', function () {
    draft = JSON.parse(JSON.stringify(state.regras));
    state.rulesTab = 'PJ'; $('r-err').textContent = ''; renderRules(); openDlg(rdlg);
  });
  document.querySelectorAll('[data-rt]').forEach(function (b) {
    b.addEventListener('click', function () { if (document.activeElement) document.activeElement.blur(); state.rulesTab = b.dataset.rt; renderRules(); });
  });
  $('r-form').addEventListener('submit', function (e) {
    e.preventDefault();
    if (document.activeElement) document.activeElement.blur();
    setTimeout(function () {
      api('/regras', { method: 'PUT', body: JSON.stringify({ regras: draft }) }).then(function (r) {
        if (r._status === 401) { closeDlg(rdlg); showLogin(); return; }
        if (!r.ok) { $('r-err').textContent = r.error || 'Erro ao salvar'; return; }
        state.regras = r.regras; closeDlg(rdlg); fillCorr(); render(); toast('Regras salvas');
      });
    }, 0);
  });

  /* ---------- exportar ---------- */
  $('export').addEventListener('click', function () {
    var list = filtered(), ms = months();
    var esc = function (v) { var s = String(v == null ? '' : v); if (/^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
    var rows = [['Cliente', 'Tipo', 'Operadora', 'Produto', 'Valor mensal', 'Vigência', 'Situação'].concat(ms.map(labelOf))];
    list.forEach(function (c) {
      rows.push([c.nome, c.tipoPessoa, c.operadora, c.produto, String(c.valor || 0).replace('.', ','), brDate(c.vigencia), c.status]
        .concat(ms.map(function (mi) { var a = amountAt(c, mi); return a ? a.v.toFixed(2).replace('.', ',') : ''; })));
    });
    var csv = '﻿' + rows.map(function (r) { return r.map(esc).join(';'); }).join('\r\n');
    var a = el('a', { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })), download: 'previsao-comissoes-' + ymOf(nowIdx()) + '.csv' });
    document.body.appendChild(a); a.click(); a.remove();
  });

  /* ---------- eventos gerais ---------- */
  document.querySelectorAll('.js-close').forEach(function (b) { b.addEventListener('click', function () { closeDlg(b.closest('dialog')); }); });
  [cdlg, pdlg, rdlg].forEach(function (d) { d.addEventListener('click', function (e) { if (e.target === d) closeDlg(d); }); });
  ['q', 'f-tipo', 'f-op', 'f-corr', 'f-status', 'f-from', 'f-horizon'].forEach(function (id) { $(id).addEventListener('input', render); });
  var rt; window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(render, 150); });

  load();
})();
