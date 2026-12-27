/* CRM · Google Ads: sugestões (aplicar só com confirmação), relatório e conexão */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  function api(path, opts) {
    opts = opts || {};
    opts.headers = { 'Content-Type': 'application/json' };
    opts.credentials = 'same-origin';
    if (opts.body && typeof opts.body !== 'string') opts.body = JSON.stringify(opts.body);
    return fetch('/admin/api' + path, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok || j.ok === false) throw new Error(j.error || ('Erro ' + r.status));
        return j;
      });
    });
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function dt(iso) { if (!iso) return ''; var d = new Date(iso); return d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); }
  function brl(v) { return 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function toast(m) { var t = $('toast'); if (!t) return alert(m); t.textContent = m; t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('show'); }, 2600); }

  var ST = { pendente: 'Pendente', aplicada: 'Aplicada', parcial: 'Aplicada em parte', recusada: 'Recusada' };
  var dlg = $('g-dialog');

  function badge(L) { var n = L.filter(function (s) { return s.status === 'pendente'; }).length; $('g-n').textContent = n; $('g-n').hidden = !n; $('g-cnt').textContent = n || ''; }
  function sugHtml(s) {
    var pend = s.status === 'pendente';
    var h = '<div class="gsug" data-id="' + s.id + '"><h4>' + esc(s.titulo) + '<span class="st st--' + esc(s.status) + '">' + esc(ST[s.status] || s.status) + '</span></h4>';
    h += '<div class="ghint">Campanha: <b>' + esc(s.campanha_nome || s.campanha_id) + '</b> · sugerida em ' + dt(s.created_at) + (s.aplicada_em && !pend ? ' · ' + (s.status === 'recusada' ? 'recusada' : 'aplicada') + ' em ' + dt(s.aplicada_em) : '') + '</div>';
    if (s.motivo) h += '<div class="motivo">' + esc(s.motivo) + '</div>';
    if (pend && s.resultado && s.resultado.teste_falhou) h += '<div class="res no">Último teste (' + dt(s.resultado.em) + '): ' + s.resultado.teste_falhou.map(function (f) { return esc(f.descricao) + ' — ' + esc(f.erro); }).join('<br>') + '</div>';
    if (pend && s.testada_em && !s.resultado) h += '<div class="res ok">Testada em ' + dt(s.testada_em) + ': o Google aceitou tudo. Nada foi alterado ainda.</div>';
    if (pend) {
      h += (s.itens || []).map(function (it, i) { return '<label><input type="checkbox" checked data-i="' + i + '"><span>' + esc(it.descricao) + '</span></label>' + (it.detalhes ? '<details><summary>Ver tudo o que será criado</summary><pre>' + esc(it.detalhes) + '</pre></details>' : ''); }).join('');
      h += '<div class="acoes"><span class="msg" data-msg></span><button type="button" class="btn btn--ghost" data-recusar>Recusar</button><button type="button" class="btn btn--ghost" data-testar title="Confere tudo no Google sem alterar nada">Testar no Google</button><button type="button" class="btn btn--accent" data-aplicar>' + (s.campanha_id === 'nova' ? 'Criar campanha (pausada)' : 'Aplicar selecionados') + '</button></div>';
    } else {
      var rs = s.resultado || (s.itens || []).map(function (it) { return { descricao: it.descricao, na: true }; });
      h += rs.map(function (r) { return '<div class="res ' + (r.na ? '' : (r.ok ? 'ok' : 'no')) + '">' + esc(r.descricao) + (r.erro ? ' — ' + esc(r.erro) : '') + '</div>'; }).join('');
    }
    return h + '</div>';
  }
  function sugLoad() {
    var box = $('g-sug');
    box.innerHTML = '<p class="ghint">Carregando…</p>';
    api('/google/sugestoes').then(function (d) {
      var L = d.sugestoes || []; badge(L);
      box.innerHTML = (d.aviso ? '<p class="gerr">' + esc(d.aviso) + '</p>' : '') + (L.length ? L.map(sugHtml).join('') : '<p class="ghint">Nenhuma sugestão ainda. Peça ao Claude para montar as campanhas: elas aparecem aqui para você conferir e criar com um clique.</p>');
    }).catch(function (e) { box.innerHTML = '<p class="gerr">' + esc(e.message) + '</p><p class="ghint">Veja a aba <b>Conexão</b>.</p>'; });
  }
  $('g-sug').addEventListener('click', function (e) {
    var box = e.target.closest('.gsug'); if (!box) return;
    var id = box.dataset.id, msg = box.querySelector('[data-msg]'), base = '/google/sugestoes/' + id + '/';
    var marcados = Array.prototype.slice.call(box.querySelectorAll('input[data-i]:checked'));
    var itens = marcados.map(function (c) { return Number(c.dataset.i); });
    function ok(t) { msg.className = 'msg gok'; msg.textContent = t; }
    function err(t) { msg.className = 'msg gerr'; msg.textContent = t; }
    if (e.target.closest('[data-recusar]')) {
      if (!confirm('Recusar esta sugestão? Nada será alterado no Google Ads.')) return;
      api(base + 'recusar', { method: 'POST', body: {} }).then(function () { toast('Sugestão recusada'); sugLoad(); }).catch(function (x) { err(x.message); });
      return;
    }
    var bt = e.target.closest('[data-testar]');
    if (bt) {
      if (!itens.length) return err('Marque ao menos um item.');
      bt.disabled = true; msg.className = 'msg'; msg.textContent = 'Testando no Google (nada será alterado)…';
      api(base + 'testar', { method: 'POST', body: { itens: itens } }).then(function () { ok('✓ O Google aceitou tudo. Nada foi alterado ainda.'); })
        .catch(function (x) { err(x.message); }).then(function () { bt.disabled = false; });
      return;
    }
    var ap = e.target.closest('[data-aplicar]'); if (!ap) return;
    if (!itens.length) return err('Marque ao menos um item.');
    var txt = marcados.map(function (c) { return '• ' + c.nextElementSibling.textContent; }).join('\n');
    if (!confirm('Aplicar no Google Ads agora?\n\n' + txt)) return;
    ap.disabled = true; msg.className = 'msg'; msg.textContent = 'Testando e aplicando no Google…';
    api(base + 'aplicar', { method: 'POST', body: { itens: itens } }).then(function (d) {
      toast(d.status === 'aplicada' ? 'Aplicado no Google Ads' : 'Aplicado em parte: veja os itens'); sugLoad();
    }).catch(function (x) { ap.disabled = false; err(x.message); });
  });

  function relLoad() {
    var box = $('g-rel');
    box.innerHTML = '<p class="ghint">Consultando o Google…</p>';
    api('/google/relatorio?dias=' + $('g-dias').value).then(function (d) {
      var c = d.campanhas || [];
      var tot = c.reduce(function (a, x) { a.custo += x.custo; a.cliques += x.cliques; a.leads += x.leads; a.fech += x.fechados; return a; }, { custo: 0, cliques: 0, leads: 0, fech: 0 });
      var h = '<p class="ghint">' + d.de.split('-').reverse().join('/') + ' a ' + d.ate.split('-').reverse().join('/') + ' · gasto ' + brl(tot.custo) + ' · ' + tot.cliques + ' cliques · ' + tot.leads + ' leads no CRM' + (tot.leads ? ' · custo por lead ' + brl(tot.custo / tot.leads) : '') + '</p>';
      h += '<div class="gwrap"><table class="gtab"><thead><tr><th>Campanha</th><th>Status</th><th>Orç./dia</th><th>Gasto</th><th>Impr.</th><th>Cliques</th><th>Conv. Google</th><th>Leads CRM</th><th>Cotação+</th><th>Fechados</th><th>R$/lead</th></tr></thead><tbody>';
      h += c.length ? c.map(function (x) { return '<tr><td>' + esc(x.nome) + '</td><td>' + (x.status === 'ENABLED' ? 'Ativa' : x.status === 'PAUSED' ? 'Pausada' : esc(x.status)) + '</td><td>' + brl(x.orcamento_dia) + '</td><td>' + brl(x.custo) + '</td><td>' + x.impressoes + '</td><td>' + x.cliques + '</td><td>' + x.conversoes_google + '</td><td>' + x.leads + '</td><td>' + x.cotacao + '</td><td>' + x.fechados + '</td><td>' + (x.leads ? brl(x.custo / x.leads) : '—') + '</td></tr>'; }).join('') : '<tr><td colspan="11">Nenhuma campanha com impressões no período.</td></tr>';
      h += '</tbody></table></div>';
      if (Array.isArray(d.termos) && d.termos.length) {
        h += '<h3 style="margin:0 0 6px;font-size:1rem;color:var(--brand)">Termos de pesquisa que mais gastaram</h3><div class="gwrap"><table class="gtab"><thead><tr><th>Termo</th><th>Campanha</th><th>Gasto</th><th>Cliques</th><th>Conv.</th></tr></thead><tbody>';
        h += d.termos.map(function (t) { return '<tr><td>' + esc(t.termo) + '</td><td>' + esc(t.campanha) + '</td><td>' + brl(t.custo) + '</td><td>' + t.cliques + '</td><td>' + t.conversoes_google + '</td></tr>'; }).join('') + '</tbody></table></div>';
      }
      box.innerHTML = h;
    }).catch(function (e) { box.innerHTML = '<p class="gerr">' + esc(e.message) + '</p>'; });
  }

  $('g-test').addEventListener('click', function () {
    var box = $('g-con'), b = this;
    b.disabled = true; box.innerHTML = '<p class="ghint">Testando…</p>';
    api('/google/teste').then(function (d) {
      var nomes = (d.conversoes || []).map(function (c) { return c.nome; });
      var falt = Object.keys(d.etapas || {}).map(function (k) { return d.etapas[k]; }).filter(function (n) { return nomes.indexOf(n) < 0; });
      box.innerHTML = '<p class="gok">✓ Conectado à conta ' + esc(d.conta) + '.</p><p class="ghint"><b>Conversões na conta:</b> ' + (nomes.length ? esc(nomes.join(', ')) : 'nenhuma') + '</p>' +
        (falt.length ? '<p class="ghint">Ainda não existem (crie em Metas → Conversões → Nova → Importar → Cliques, com estes nomes exatos): <b>' + esc(falt.join(', ')) + '</b></p>' : '<p class="gok">✓ Todas as conversões das etapas do CRM existem.</p>');
    }).catch(function (e) { box.innerHTML = '<p class="gerr">' + esc(e.message) + '</p>'; }).then(function () { b.disabled = false; });
  });

  Array.prototype.forEach.call(document.querySelectorAll('[data-gtab]'), function (b) {
    b.addEventListener('click', function () {
      Array.prototype.forEach.call(document.querySelectorAll('[data-gtab]'), function (x) { x.classList.toggle('is-active', x === b); });
      Array.prototype.forEach.call(document.querySelectorAll('[data-gpane]'), function (p) { p.hidden = p.dataset.gpane !== b.dataset.gtab; });
      if (b.dataset.gtab === 'rel' && !$('g-rel').innerHTML) relLoad();
    });
  });
  $('g-rel-go').addEventListener('click', relLoad);
  $('g-dias').addEventListener('change', relLoad);
  $('g-open').addEventListener('click', function () { dlg.showModal(); sugLoad(); });
  $('g-close').addEventListener('click', function () { dlg.close(); });
  // contador de pendentes (silencioso se o Google ainda não estiver conectado)
  setTimeout(function () { if (!$('app').hidden) api('/google/sugestoes').then(function (d) { badge(d.sugestoes || []); }).catch(function () {}); }, 1500);
})();
