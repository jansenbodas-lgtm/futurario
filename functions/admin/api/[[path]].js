// /admin/api/* — API do CRM (Cloudflare Pages Function)
import {
  json, clean, readJSON, STATUSES, SESSION_TTL_S, safeEqual, createSession, isAuthed,
  sessionCookie, listLeads, findLeadKey, toCSV, rateLimited, adminPassword, normalizeStatus, leadKey, applyLeadPatch, upsertContractFromLead, inferTipoPessoa, getRules,
} from '../../../lib/cf.js';
import { gaql, nomesGoogle, conjuntoDoLead, origemGoogle, adsHeaders, erroGoogleAds, googleEnabled, buscarConversoes, relatorioGoogle, painelGoogle, analiseCampanha, enviarEtapaGoogle, customerId, setConfig } from '../../../lib/google.js';
import { listarSugestoes, criarSugestao, aplicarSugestao, recusarSugestao } from '../../../lib/sugestoes.js';

// etapas do CRM que viram conversão no Google Ads (ação de conversão "Importação" com este nome)
const GOOGLE_ETAPAS = {
  cotacao_enviada: 'CRM_CotacaoEnviada', negociando: 'CRM_Negociando',
  aguardando_vigencia: 'CRM_AguardandoVigencia', fechado: 'CRM_NegocioFechado',
};
async function etapaParaGoogle(env, lead) {
  const nome = GOOGLE_ETAPAS[lead.status];
  if (!nome || !googleEnabled(env) || !lead.gclid) return;
  try {
    const r = await enviarEtapaGoogle(env, { ...lead, created_at: lead.criadoEm, telefone_digitos: String(lead.telefone || '').replace(/\D/g, '') }, nome);
    const em = new Date().toISOString();
    if (r.ok) lead.historico.push({ em, tipo: 'google', texto: `Google Ads: ${nome} enviado` });
    else if (r.error) lead.historico.push({ em, tipo: 'google', texto: `Google Ads: falha ao enviar ${nome} (${r.error})` });
    else if (r.skipped) lead.historico.push({ em, tipo: 'google', texto: `Google Ads: ${nome} não enviado (${r.motivo})` });
  } catch (err) {
    lead.historico.push({ em: new Date().toISOString(), tipo: 'google', texto: `Google Ads: falha (${err.message})` });
  }
}
const SEM_GOOGLE = 'Google Ads ainda não conectado (faltam os Secrets GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET e GOOGLE_REFRESH_TOKEN no Worker futurario).';

async function rotasGoogle(route, method, request, env, url) {
  const p = route.split('/').filter(Boolean); // ['google', ...]
  if (p[1] === 'teste' && method === 'GET') {
    if (!googleEnabled(env)) return json({ ok: false, error: SEM_GOOGLE });
    try {
      const map = await buscarConversoes(env);
      await setConfig(env.LEADS, 'google_conversoes', map);
      // tag do site: qual ação de conversão usa o rótulo configurado no Cloudflare (Secret id_google_ads)
      const rot = String(env.id_google_ads || env.GOOGLE_ADS_LABEL || '').trim().split('/').pop();
      const site = { id: 'AW-854308397', rotulo: rot, acao: null };
      try {
        const web = await gaql(env, "SELECT conversion_action.name, conversion_action.status, conversion_action.primary_for_goal, conversion_action.tag_snippets FROM conversion_action WHERE conversion_action.type = 'WEBPAGE' AND conversion_action.status = 'ENABLED'");
        site.tags = web.map((x) => {
          const c = x.conversionAction || {}, m = JSON.stringify(c.tagSnippets || []).match(/AW-(\d+)\/([A-Za-z0-9_-]+)/);
          const t = { nome: c.name, principal: c.primaryForGoal === true, conta_tag: m ? 'AW-' + m[1] : '', rotulo: m ? m[2] : '' };
          if (m && m[2] === rot) site.acao = c.name;
          return t;
        });
      } catch (e) { site.erro = e.message; }
      return json({ ok: true, conta: customerId(env), conversoes: Object.entries(map).map(([nome, v]) => ({ nome, id: v.id, tipo: v.tipo })), etapas: GOOGLE_ETAPAS, site });
    } catch (err) {
      // diagnóstico: quais contas este login enxerga e o erro completo
      const diag = {};
      try {
        const v = env.GOOGLE_ADS_API_VERSION || 'v26';
        const r = await fetch(`https://googleads.googleapis.com/${v}/customers:listAccessibleCustomers`, { headers: await adsHeaders(env) });
        const d = await r.json().catch(() => ({}));
        diag.contas = r.ok ? (d.resourceNames || []).map((x) => x.split('/')[1]) : erroGoogleAds(d, r.status);
        const r2 = await fetch(`https://googleads.googleapis.com/${v}/customers/${customerId(env)}/googleAds:search`, { method: 'POST', headers: await adsHeaders(env), body: JSON.stringify({ query: 'SELECT customer.id FROM customer' }) });
        diag.detalhe = r2.ok ? 'ok' : erroGoogleAds(await r2.json().catch(() => ({})), r2.status);
      } catch (e) { diag.falha = e.message; }
      return json({ ok: false, error: err.message, diag });
    }
  }
  if (!googleEnabled(env)) return json({ ok: false, error: SEM_GOOGLE }, 400);
  try {
    // Relatório Google (botão próprio no CRM): campanhas, grupos, palavras, termos, dia a dia + leads do CRM
    if (p[1] === 'painel' && method === 'GET') {
      const dias = Math.min(Math.max(parseInt(url.searchParams.get('dias') || '7', 10) || 7, 1), 365);
      const ok = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : undefined;
      const r = await painelGoogle(env, { dias, de: ok(url.searchParams.get('de')), ate: ok(url.searchParams.get('ate')) });
      // leads do CRM no período que vieram do Google (pelos parâmetros do anúncio)
      const ini = new Date(r.de + 'T00:00:00-03:00').getTime(), fim = new Date(r.ate + 'T23:59:59-03:00').getTime();
      const AV = ['cotacao_enviada', 'negociando', 'aguardando_vigencia', 'fechado'];
      const leads = (await listLeads(env)).filter((l) => {
        const t = new Date(l.criadoEm).getTime();
        return t >= ini && t <= fim && (l.gclid || /google/i.test(l.utm_source || ''));
      });
      const conta = (chave) => { const o = {}; leads.forEach((l) => { const k = chave(l); if (!k) return; const x = o[k] = o[k] || { leads: 0, cotacao: 0, fechados: 0 }; x.leads++; if (AV.includes(l.status)) x.cotacao++; if (['aguardando_vigencia', 'fechado'].includes(l.status)) x.fechados++; }); return o; };
      const porCamp = conta((l) => l.utm_campaign || (l.google && l.google.campanha_id)), porGrupo = conta((l) => l.utm_content), porPalavra = conta((l) => l.utm_term && l.utm_content ? l.utm_content + '|' + String(l.utm_term).toLowerCase() : '');
      const zero = { leads: 0, cotacao: 0, fechados: 0 };
      if (Array.isArray(r.campanhas)) r.campanhas.forEach((c) => Object.assign(c, porCamp[c.id] || zero));
      if (Array.isArray(r.grupos)) r.grupos.forEach((g) => Object.assign(g, porGrupo[g.id] || zero));
      if (Array.isArray(r.palavras)) r.palavras.forEach((k) => Object.assign(k, porPalavra[k.grupo_id + '|' + k.texto.toLowerCase()] || zero));
      r.leads = leads.length;
      const nC = {}, nG = {};
      if (Array.isArray(r.campanhas)) r.campanhas.forEach((c) => { nC[c.id] = c.nome; });
      if (Array.isArray(r.grupos)) r.grupos.forEach((g) => { nG[g.id] = g.nome; });
      r.leads_lista = leads.sort((a, b) => (a.criadoEm < b.criadoEm ? 1 : -1)).slice(0, 100).map((l) => ({ id: l.id, nome: l.nome, criadoEm: l.criadoEm, status: l.status,
        campanha: (l.google && l.google.campanha) || nC[l.utm_campaign] || l.utm_campaign || '', grupo: (l.google && l.google.conjunto) || nG[l.utm_content] || l.utm_content || '', palavra: (l.google && l.google.palavra) || l.utm_term || '' }));
      return json({ ok: true, ...r });
    }
    if (p[1] === 'relatorio' && method === 'GET') {
      const dias = Math.min(Math.max(parseInt(url.searchParams.get('dias') || '30', 10) || 30, 1), 90);
      const de = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('de') || '') ? url.searchParams.get('de') : undefined;
      const ate = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('ate') || '') ? url.searchParams.get('ate') : undefined;
      // gclids dos leads por dia, para ligar cada lead à campanha
      const leads = await listLeads(env);
      const gclidsPorDia = {};
      leads.filter((l) => l.gclid).forEach((l) => { const d = String(l.criadoEm).slice(0, 10); (gclidsPorDia[d] = gclidsPorDia[d] || []).push(l.gclid); });
      const rel = await relatorioGoogle(env, { dias, de, ate, gclidsPorDia });
      const porCamp = {};
      leads.forEach((l) => {
        const c = l.gclid && rel.gclidCampanha[l.gclid];
        if (!c) return;
        const o = porCamp[c.id] = porCamp[c.id] || { leads: 0, cotacao: 0, negociando: 0, fechados: 0 };
        o.leads++;
        if (['cotacao_enviada', 'negociando', 'aguardando_vigencia', 'fechado'].includes(l.status)) o.cotacao++;
        if (['negociando', 'aguardando_vigencia', 'fechado'].includes(l.status)) o.negociando++;
        if (['aguardando_vigencia', 'fechado'].includes(l.status)) o.fechados++;
      });
      rel.campanhas.forEach((c) => Object.assign(c, porCamp[c.id] || { leads: 0, cotacao: 0, negociando: 0, fechados: 0 }));
      delete rel.gclidCampanha;
      return json({ ok: true, ...rel });
    }
    // Planejador de palavras-chave (somente leitura): volume, concorrência e lance para o topo
    if (p[1] === 'palavras' && method === 'POST') {
      const b = await readJSON(request, 50000);
      const v = env.GOOGLE_ADS_API_VERSION || 'v26';
      const geo = (Array.isArray(b.locais) && b.locais.length ? b.locais : ['1001773']).slice(0, 10).map((g) => 'geoTargetConstants/' + String(g).replace(/\D/g, ''));
      const base = { language: 'languageConstants/1014', geoTargetConstants: geo, keywordPlanNetwork: 'GOOGLE_SEARCH' };
      const fx = (m) => Math.round(Number(m || 0) / 10000) / 100;
      const map = (r) => ({ texto: r.text, buscas_mes: Number((r.keywordMetrics || r.keywordIdeaMetrics || {}).avgMonthlySearches || 0),
        concorrencia: (r.keywordMetrics || r.keywordIdeaMetrics || {}).competition || '', indice: Number((r.keywordMetrics || r.keywordIdeaMetrics || {}).competitionIndex || 0),
        topo_min: fx((r.keywordMetrics || r.keywordIdeaMetrics || {}).lowTopOfPageBidMicros), topo_max: fx((r.keywordMetrics || r.keywordIdeaMetrics || {}).highTopOfPageBidMicros) });
      const out = {};
      if (Array.isArray(b.exatas) && b.exatas.length) {
        const r = await fetch(`https://googleads.googleapis.com/${v}/customers/${customerId(env)}:generateKeywordHistoricalMetrics`, { method: 'POST', headers: await adsHeaders(env), body: JSON.stringify({ ...base, keywords: b.exatas.slice(0, 1000) }) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(erroGoogleAds(d, r.status));
        out.exatas = (d.results || []).map(map);
      }
      if (Array.isArray(b.sementes) && b.sementes.length) {
        const r = await fetch(`https://googleads.googleapis.com/${v}/customers/${customerId(env)}:generateKeywordIdeas`, { method: 'POST', headers: await adsHeaders(env), body: JSON.stringify({ ...base, keywordSeed: { keywords: b.sementes.slice(0, 20) }, pageSize: 300 }) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(erroGoogleAds(d, r.status));
        out.ideias = (d.results || []).map(map);
      }
      return json({ ok: true, ...out });
    }
    if (p[1] === 'analise' && method === 'GET') {
      const dias = Math.min(Math.max(parseInt(url.searchParams.get('dias') || '30', 10) || 30, 1), 90);
      return json({ ok: true, ...(await analiseCampanha(env, url.searchParams.get('campanha') || '', dias)) });
    }
    if (p[1] === 'sugestoes') {
      if (p.length === 2 && method === 'GET') return json(await listarSugestoes(env));
      if (p.length === 2 && method === 'POST') return json(await criarSugestao(env, await readJSON(request, 300000)), 201);
      const sid = Number(p[2]);
      if (!Number.isInteger(sid) || sid <= 0) return json({ ok: false, error: 'ID inválido.' }, 400);
      if (p[3] === 'aplicar' && method === 'POST') { const b = await readJSON(request); return json(await aplicarSugestao(env, sid, b.itens)); }
      if (p[3] === 'testar' && method === 'POST') { const b = await readJSON(request); return json(await aplicarSugestao(env, sid, b.itens, { soTeste: true })); }
      if (p[3] === 'recusar' && method === 'POST') return json(await recusarSugestao(env, sid));
    }
  } catch (err) {
    return json({ ok: false, error: err.message }, 400);
  }
  return json({ ok: false, error: 'Rota não encontrada.' }, 404);
}

export async function onRequest({ request, env, params }) {
  if (!env.LEADS) return json({ ok: false, error: 'Armazenamento não configurado (KV LEADS).' }, 500);

  const route = '/' + (Array.isArray(params.path) ? params.path.join('/') : params.path || '');
  const method = request.method;

  if (route === '/login' && method === 'POST') {
    const ip = request.headers.get('cf-connecting-ip') || '';
    if (ip && (await rateLimited(env, `login:${ip}`, 10, 900))) {
      return json({ ok: false, error: 'Muitas tentativas. Aguarde 15 minutos.' }, 429);
    }
    let body;
    try { body = await readJSON(request); } catch (_) { return json({ ok: false }, 400); }
    if (!(await safeEqual(body.senha || '', adminPassword(env)))) {
      return json({ ok: false, error: 'Senha incorreta.' }, 401);
    }
    return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie(await createSession(env, 'crm'), SESSION_TTL_S, 'crm') });
  }

  if (route === '/logout' && method === 'POST') {
    return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie('', 0, 'crm') });
  }

  if (!(await isAuthed(request, env, 'crm'))) return json({ ok: false, error: 'Não autenticado.' }, 401);

  if (route === '/leads' && method === 'POST') {
    let body;
    try { body = await readJSON(request); } catch (_) { return json({ ok: false, error: 'Requisição inválida.' }, 400); }
    const nome = clean(body.nome, 120);
    const telefone = clean(body.telefone, 30).replace(/[^\d+()\s-]/g, '');
    const email = clean(body.email, 160).toLowerCase();
    if (nome.length < 2) return json({ ok: false, error: 'Informe o nome.' }, 422);
    if (telefone.replace(/\D/g, '').length < 10) return json({ ok: false, error: 'Informe o telefone com DDD.' }, 422);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json({ ok: false, error: 'E-mail inválido.' }, 422);
    const now = new Date().toISOString();
    const lead = {
      id: crypto.randomUUID(), criadoEm: now, atualizadoEm: now,
      nome, telefone, email,
      tipoPlano: clean(body.tipoPlano, 60), vidas: clean(body.vidas, 20),
      tipoPessoa: ['PF', 'PJ'].includes(body.tipoPessoa) ? body.tipoPessoa : inferTipoPessoa(body.tipoPlano),
      origem: 'manual', utm_source: clean(body.fonte, 60),
      utm_medium: '', utm_campaign: '', utm_term: '', utm_content: '', gclid: '', fbclid: '',
      pagina: '', referrer: '', ip: '', cidade: '',
      status: STATUSES.includes(body.status) ? body.status : 'primeiro_contato',
      notas: clean(body.notas, 2000),
      corretor: clean(body.corretor, 40),
      historico: [{ em: now, tipo: 'criado', texto: `Lead cadastrado manualmente (${clean(body.fonte, 60) || 'manual'})` }],
    };
    if (lead.status === 'fechado' && (await upsertContractFromLead(env, lead)) === 'criado') {
      lead.historico.push({ em: now, tipo: 'contrato', texto: 'Copiado para o Negócio Fechado (acompanhamento de comissões)' });
    }
    await env.LEADS.put(leadKey(lead), JSON.stringify(lead));
    return json({ ok: true, lead }, 201);
  }

  if (route.startsWith('/google/') && !route.startsWith('/google/origem/')) return rotasGoogle(route, method, request, env, new URL(request.url));

  if (route === '/leads' && method === 'GET') {
    const leads = await listLeads(env);
    // nome da campanha / grupo / palavra do Google (pelos UTMs do anúncio; nomes em cache por 6 h)
    if (googleEnabled(env) && leads.some((l) => /google/i.test(l.utm_source || ''))) {
      try {
        const nomes = await nomesGoogle(env);
        leads.forEach((l) => {
          if (l.google) return;
          const c = conjuntoDoLead(nomes, l);
          if (c) l.google = { ...c, palavra: l.utm_term || '' };
        });
      } catch (_) { /* sem Google agora: mostra só os UTMs */ }
    }
    let parceiros = [];
    try { parceiros = ((await getRules(env)).PARC || {}).nomes || []; } catch (_) { /* ok */ }
    return json({ ok: true, leads, statuses: STATUSES, parceiros });
  }

  const og = route.match(/^\/google\/origem\/([0-9a-f-]{36})$/);
  if (og && method === 'GET') {
    if (!googleEnabled(env)) return json({ ok: true, google: null });
    const key = await findLeadKey(env, og[1]);
    if (!key) return json({ ok: false, error: 'Lead não encontrado.' }, 404);
    const lead = await env.LEADS.get(key, 'json');
    try {
      const o = await origemGoogle(env, { ...lead, created_at: lead.criadoEm });
      if (o && o.fonte !== 'link do anúncio') { lead.google = o; await env.LEADS.put(key, JSON.stringify(lead)); }
      return json({ ok: true, google: o || null });
    } catch (err) { return json({ ok: false, error: err.message }); }
  }

  if (route === '/leads.csv' && method === 'GET') {
    const stamp = new Date().toISOString().slice(0, 10);
    return new Response(toCSV(await listLeads(env)), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="leads-futura-rio-${stamp}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  }

  const m = route.match(/^\/leads\/([0-9a-f-]{36})$/);
  if (m) {
    const key = await findLeadKey(env, m[1]);
    if (!key) return json({ ok: false, error: 'Lead não encontrado.' }, 404);

    if (method === 'PATCH') {
      let body;
      try { body = await readJSON(request); } catch (_) { return json({ ok: false }, 400); }
      const lead = await env.LEADS.get(key, 'json');
      lead.status = normalizeStatus(lead.status);
      const antes = lead.status;
      const err = applyLeadPatch(lead, body);
      if (err) return json({ ok: false, error: err }, 422);
      if (lead.status === 'fechado') {
        const r = await upsertContractFromLead(env, lead);
        if (r === 'criado') lead.historico.push({ em: lead.atualizadoEm, tipo: 'contrato', texto: 'Copiado para o Negócio Fechado (acompanhamento de comissões)' });
      }
      if (lead.status !== antes) await etapaParaGoogle(env, lead);
      await env.LEADS.put(key, JSON.stringify(lead));
      return json({ ok: true, lead });
    }

    if (method === 'DELETE') {
      await env.LEADS.delete(key);
      return json({ ok: true });
    }
  }

  return json({ ok: false, error: 'Rota não encontrada.' }, 404);
}
