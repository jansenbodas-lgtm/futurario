/* CRM · Relatório Google Ads (somente leitura): campanhas, grupos, palavras, termos pesquisados, dia a dia e leads */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var dlg = $('r-dialog'); if (!dlg) return;
  var dados = null, aba = 'camp', filtro = '', soRuins = false;
  var ETAPA = { novo: 'Novo', primeiro_contato: '1º contato', cotacao_enviada: 'Cotação enviada', negociando: 'Negociando', aguardando_vigencia: 'Aguardando vigência', fechado: 'Fechado', perdido: 'Perdido' };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function brl(v) { return 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function num(v) { return Number(v || 0).toLocaleString('pt-BR'); }
  function pc(v) { return v == null ? '–' : String(v).replace('.', ',') + '%'; }
  function dbr(d) { return d ? d.split('-').reverse().join('/') : ''; }
  function hoje(off) { var d = new Date(Date.now() - 3 * 3600000 - (off || 0) * 86400000); return d.toISOString().slice(0, 10); }

  function periodo() {
    var v = $('r-per').value;
    Array.prototype.forEach.call(document.querySelectorAll('.r-livre'), function (l) { l.hidden = v !== 'livre'; });
    if (v === 'hoje') return '?de=' + hoje(0) + '&ate=' + hoje(0);
    if (v === 'ontem') return '?de=' + hoje(1) + '&ate=' + hoje(1);
    if (v === 'mes') return '?de=' + hoje(0).slice(0, 8) + '01&ate=' + hoje(0);
    if (v === 'livre') return ($('r-de').value && $('r-ate').value) ? '?de=' + $('r-de').value + '&ate=' + $('r-ate').value : null;
    return '?dias=' + v;
  }

  function carregar() {
    var q = periodo(); if (!q) return;
    $('r-resumo').innerHTML = '<p class="ghint">Consultando o Google…</p>'; $('r-body').innerHTML = '';
    fetch('/admin/api/google/painel' + q, { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (d) {
      if (!d.ok) throw new Error(d.error || 'Erro ao consultar o Google');
      dados = d; resumo(); corpo();
    }).catch(function (e) { $('r-resumo').innerHTML = '<p class="gerr">' + esc(e.message) + '</p>'; });
  }

  function resumo() {
    var c = Array.isArray(dados.campanhas) ? dados.campanhas : [];
    var t = c.reduce(function (a, x) { a.custo += x.custo; a.impr += x.impressoes; a.cli += x.cliques; a.conv += x.conversoes; return a; }, { custo: 0, impr: 0, cli: 0, conv: 0 });
    var card = function (v, l, hl) { return '<div class="rcard' + (hl ? ' rcard--hl' : '') + '"><b>' + v + '</b><span>' + l + '</span></div>'; };
    $('r-resumo').innerHTML = '<p class="ghint">' + dbr(dados.de) + ' a ' + dbr(dados.ate) + '</p><div class="rcards">' +
      card(brl(t.custo), 'Gasto') + card(num(t.impr), 'Impressões') + card(num(t.cli), 'Cliques') +
      card(pc(t.impr ? Math.round(t.cli / t.impr * 1000) / 10 : 0), 'CTR (cliques ÷ impressões)') +
      card(brl(t.cli ? t.custo / t.cli : 0), 'Custo por clique') + card(String(t.conv).replace('.', ','), 'Conversões no Google') +
      card(num(dados.leads), 'Leads no CRM', true) + card(dados.leads ? brl(t.custo / dados.leads) : '–', 'Custo por lead', true) + '</div>';
  }

  function tabela(cab, linhas, vazio) {
    if (!Array.isArray(linhas)) return '<p class="gerr">' + esc(linhas && linhas.erro) + '</p>';
    if (!linhas.length) return '<p class="ghint">' + (vazio || 'Nada neste período.') + '</p>';
    return '<div class="gwrap"><table class="gtab"><thead><tr>' + cab.map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr></thead><tbody>' + linhas.join('') + '</tbody></table></div>';
  }
  function tr(cls, cels) { return '<tr' + (cls ? ' class="' + cls + '"' : '') + '>' + cels.map(function (c, i) { return '<td' + (i === 0 ? '' : '') + '>' + c + '</td>'; }).join('') + '</tr>'; }
  // gastou bem sem trazer nada → destaca; trouxe lead/conversão → verde
  function cor(x) { var conv = (x.leads || 0) + (x.conversoes || 0); return conv > 0 ? 'r-bom' : (x.custo >= 30 ? 'r-ruim' : ''); }
  function filtrar(L, campos) {
    if (!Array.isArray(L)) return L;
    var f = filtro.toLowerCase();
    return L.filter(function (x) {
      if (soRuins && ((x.leads || 0) + (x.conversoes || 0) > 0 || !x.custo)) return false;
      return !f || campos.some(function (k) { return String(x[k] || '').toLowerCase().indexOf(f) >= 0; });
    });
  }
  function barra(ph) {
    return '<div class="r-filtro"><input type="search" id="r-busca" placeholder="' + ph + '" value="' + esc(filtro) + '"><label><input type="checkbox" id="r-ruins"' + (soRuins ? ' checked' : '') + '> Só o que gastou sem trazer resultado</label></div>';
  }
  var LEG = '<p class="ghint">Verde: trouxe lead ou conversão. Laranja: gastou R$ 30 ou mais sem trazer nada.</p>';

  function corpo() {
    if (!dados) return;
    var h = '';
    if (aba === 'camp') {
      h = tabela(['Campanha', 'Status', 'Orç./dia', 'Gasto', 'Impr.', 'Cliques', 'CTR', 'CPC médio', 'Conv. Google', 'Leads CRM', 'Cotação+', 'Fechados', 'R$/lead', 'Parcela de impr.', 'Perdida p/ orçamento', 'Perdida p/ ranking'],
        Array.isArray(dados.campanhas) ? dados.campanhas.map(function (x) {
          return tr(cor(x), [esc(x.nome), esc(x.status), brl(x.orcamento_dia), brl(x.custo), num(x.impressoes), num(x.cliques), pc(x.ctr), brl(x.cpc), x.conversoes, x.leads, x.cotacao, x.fechados, x.leads ? brl(x.custo / x.leads) : '–', pc(x.parcela), pc(x.perdida_orcamento), pc(x.perdida_ranking)]);
        }) : dados.campanhas, 'Nenhuma campanha com impressões neste período.') + LEG +
        '<p class="ghint"><b>Parcela de impressões:</b> de cada 100 buscas em que o anúncio poderia aparecer, em quantas apareceu. <b>Perdida p/ orçamento:</b> a verba do dia acabou. <b>Perdida p/ ranking:</b> o lance ou a qualidade do anúncio não foram suficientes.</p>';
    } else if (aba === 'grupos') {
      var G = filtrar(dados.grupos, ['nome', 'campanha']);
      h = barra('Buscar grupo…') + tabela(['Grupo', 'Campanha', 'Status', 'CPC máx.', 'Gasto', 'Impr.', 'Cliques', 'CTR', 'CPC médio', 'Conv. Google', 'Leads CRM', 'Cotação+', 'R$/lead'],
        Array.isArray(G) ? G.map(function (x) { return tr(cor(x), [esc(x.nome), esc(x.campanha), esc(x.status), brl(x.cpc_max), brl(x.custo), num(x.impressoes), num(x.cliques), pc(x.ctr), brl(x.cpc), x.conversoes, x.leads, x.cotacao, x.leads ? brl(x.custo / x.leads) : '–']); }) : G) + LEG;
    } else if (aba === 'palavras') {
      var P = filtrar(dados.palavras, ['texto', 'grupo', 'campanha']);
      h = barra('Buscar palavra-chave…') + tabela(['Palavra-chave', 'Tipo', 'Grupo', 'Status', 'Qualidade', 'Gasto', 'Impr.', 'Cliques', 'CTR', 'CPC médio', 'Conv. Google', 'Leads CRM'],
        Array.isArray(P) ? P.map(function (x) { return tr(cor(x), [esc(x.texto), esc(x.tipo), esc(x.grupo), esc(x.status), x.qualidade ? x.qualidade + '/10' : '–', brl(x.custo), num(x.impressoes), num(x.cliques), pc(x.ctr), brl(x.cpc), x.conversoes, x.leads]); }) : P) + LEG +
        '<p class="ghint"><b>Qualidade</b> (1 a 10): nota do Google para a palavra, o anúncio e a página. Abaixo de 5, o clique sai mais caro.</p>';
    } else if (aba === 'termos') {
      var T = filtrar(dados.termos, ['termo', 'grupo', 'campanha', 'palavra']);
      h = barra('Buscar termo pesquisado…') + '<p class="ghint">O que as pessoas digitaram no Google antes de ver o seu anúncio. Se aparecer algo que não tem nada a ver (ex.: "boleto", "emprego"), peça ao Claude para bloquear.</p>' +
        tabela(['Termo pesquisado', 'Palavra-chave que ativou', 'Grupo', 'Situação', 'Gasto', 'Impr.', 'Cliques', 'CTR', 'CPC médio', 'Conv. Google'],
        Array.isArray(T) ? T.map(function (x) { return tr(cor(x), [esc(x.termo), esc(x.palavra), esc(x.grupo), x.situacao ? '<span class="r-tag">' + esc(x.situacao) + '</span>' : '', brl(x.custo), num(x.impressoes), num(x.cliques), pc(x.ctr), brl(x.cpc), x.conversoes]); }) : T, 'Nenhum termo neste período (o Google mostra os termos com 1 a 2 dias de atraso).') + LEG;
    } else if (aba === 'dias') {
      var D = Array.isArray(dados.por_dia) ? dados.por_dia.slice().sort(function (a, b) { return a.data < b.data ? 1 : -1; }) : dados.por_dia;
      h = tabela(['Dia', 'Gasto', 'Impr.', 'Cliques', 'CTR', 'CPC médio', 'Conv. Google'],
        Array.isArray(D) ? D.map(function (x) { return tr('', [dbr(x.data), brl(x.custo), num(x.impressoes), num(x.cliques), pc(x.ctr), brl(x.cpc), x.conversoes]); }) : D) +
        '<h3 style="margin:6px 0;font-size:1rem;color:var(--brand)">Por aparelho</h3>' +
        tabela(['Aparelho', 'Gasto', 'Impr.', 'Cliques', 'CTR', 'CPC médio', 'Conv. Google'],
        Array.isArray(dados.dispositivos) ? dados.dispositivos.map(function (x) { return tr('', [esc(x.nome), brl(x.custo), num(x.impressoes), num(x.cliques), pc(x.ctr), brl(x.cpc), x.conversoes]); }) : dados.dispositivos);
    } else if (aba === 'leads') {
      h = tabela(['Lead', 'Chegou em', 'Etapa', 'Campanha', 'Grupo', 'Palavra-chave'],
        (dados.leads_lista || []).map(function (l) { var d = new Date(l.criadoEm); return tr(['aguardando_vigencia', 'fechado'].indexOf(l.status) >= 0 ? 'r-bom' : '', [esc(l.nome), d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }), esc(ETAPA[l.status] || l.status), esc(l.campanha), esc(l.grupo), esc(l.palavra)]); }),
        'Nenhum lead do Google neste período.');
    }
    $('r-body').innerHTML = h;
    var b = $('r-busca'); if (b) { b.addEventListener('input', function () { filtro = b.value; var pos = b.selectionStart; corpo(); var n = $('r-busca'); n.focus(); n.setSelectionRange(pos, pos); }); }
    var r = $('r-ruins'); if (r) r.addEventListener('change', function () { soRuins = r.checked; corpo(); });
  }

  Array.prototype.forEach.call(document.querySelectorAll('[data-rtab]'), function (bt) {
    bt.addEventListener('click', function () {
      Array.prototype.forEach.call(document.querySelectorAll('[data-rtab]'), function (x) { x.classList.toggle('is-active', x === bt); });
      aba = bt.dataset.rtab; filtro = ''; soRuins = false; corpo();
    });
  });
  $('r-per').addEventListener('change', function () { if ($('r-per').value !== 'livre') carregar(); else periodo(); });
  $('r-de').addEventListener('change', carregar); $('r-ate').addEventListener('change', carregar);
  $('r-go').addEventListener('click', carregar);
  $('r-open').addEventListener('click', function () { dlg.showModal(); carregar(); });
  $('r-close').addEventListener('click', function () { dlg.close(); });
})();
