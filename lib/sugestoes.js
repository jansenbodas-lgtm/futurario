// Sugestões de mudança em campanhas do Google Ads, aplicadas só com confirmação no CRM.
//
// Fluxo: uma sugestão (lista de itens) é cadastrada -> o CRM mostra cada item com o
// "antes -> depois" -> o usuário marca o que quer e clica em Aplicar -> o CRM faz um
// teste completo no Google (validateOnly) e, só se tudo passar, aplica de verdade.
// Cada aplicação fica registrada aqui e no Histórico de alterações do Google Ads.
//
// Tipos de item aceitos (lista fechada):
//   adicionar_palavras  { grupo_id, palavras: [{ texto, correspondencia: EXACT|PHRASE|BROAD }] }
//   pausar_palavra      { grupo_id, criterio_id, texto }
//                       aceita também { grupo: "nome", cpc } no lugar de grupo_id; se a palavra já existir, reativa/ajusta o lance
//   pausar_palavras     { palavras: ["texto", ...] }          acha pelo texto, em qualquer grupo da campanha
//   cpc_palavras        { cpc, palavras: ["texto", ...] }     sobe o CPC máximo dessas palavras (nunca abaixa)
//   negativas_campanha  { palavras: [{ texto, correspondencia }] }
//   presenca            {}                      região: só quem está/costuma estar no local
//   cpa_desejado        { valor }               R$ (Maximizar conversões / CPA desejado)
//   orcamento           { valor }               R$ por dia
//   horario             { dias: [...], inicio, fim }   horas inteiras (0-24)
//   criar_campanha      campanha de pesquisa completa, criada PAUSADA (ver normalizarCriacao)
//   renda_familiar      { faixas: { INCOME_RANGE_90_UP: "incluir"|"excluir"|<ajuste em %>, ... } }
//                       vale para todos os grupos da campanha; "Desconhecido" nunca é excluído
// Na campanha que já existe (tudo o que é criado nasce PAUSADO; "publicar" ativa depois):
//   criar_grupo         { nome, cpc?, palavras: [...], negativas?: [...], anuncio: { titulos, descricoes, url_final, caminho1?, caminho2? } }
//   novo_anuncio        { anuncio, exceto?: [nomes de grupos], grupos?: [só estes grupos] }   1 anúncio novo em cada grupo que já existe
//   trocar_anuncios     { grupo, anuncios: [...] }                pausa os anúncios ativos do grupo e cria estes, já ATIVOS (máx. 3)
//   adicionar_locais    { locais: ["São Paulo", ...] }            soma às regiões atuais
//   extensoes           { sitelinks: [{ texto, d1, d2, url }], destaques: [...], snippet: { cabecalho, valores }, telefone }
//   sufixo_url          { sufixo }                                sufixo do URL final da campanha (UTMs)
//   lance_cliques       { cpc_max }                               Maximizar cliques com CPC máximo
//   publicar            { grupos: [nomes], anuncios_url: [urls], pausar_url: [urls], extensoes: true }
//   presenca_interesse  {}                                        região: "Presença ou interesse"
//   publicos_observacao { segmentos: [{ nome, busca, tipo: IN_MARKET|AFFINITY }], listas?: [{ nome, busca }], personalizados?: [{ nome, busca }] }
//                       públicos em OBSERVAÇÃO (não restringem o alcance), procurados pelo nome na conta/Google
//   regiao_raio         { nome, lat, lng, raio_km }        TROCA as regiões atuais por um raio em volta de um ponto
//   trocar_horario      { dias: [...], inicio, fim }       TROCA a programação de horário atual (horas inteiras)
//   cpc_grupo           { grupo_id, cpc }                  CPC máximo de um grupo (lance manual)
import { gaql, mutate, mutateGeral, customerId } from "./google.js";
import { PRONTAS } from "./sugestoes-prontas.js";

const DIAS = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];
const DIA_PT = { MONDAY: "seg", TUESDAY: "ter", WEDNESDAY: "qua", THURSDAY: "qui", FRIDAY: "sex", SATURDAY: "sáb", SUNDAY: "dom" };
const MATCH = ["EXACT", "PHRASE", "BROAD"];
const MATCH_PT = { EXACT: "exata", PHRASE: "frase", BROAD: "ampla" };
const TIPOS = ["adicionar_palavras", "pausar_palavra", "pausar_palavras", "cpc_palavras", "negativas_campanha", "presenca", "cpa_desejado", "orcamento", "horario", "criar_campanha", "renda_familiar",
  "criar_grupo", "novo_anuncio", "trocar_anuncios", "adicionar_locais", "extensoes", "sitelinks_grupo", "sufixo_url", "lance_cliques", "publicar", "presenca_interesse", "publicos_observacao", "idiomas", "horario_24h", "parcela_impressoes", "conversoes_principal", "regiao_raio", "trocar_horario", "cpc_grupo"];
const TIPOS_EXTRA = ["criar_grupo", "novo_anuncio", "trocar_anuncios", "adicionar_locais", "extensoes", "sitelinks_grupo", "sufixo_url", "lance_cliques", "publicar", "presenca_interesse", "publicos_observacao", "idiomas", "horario_24h", "parcela_impressoes", "conversoes_principal", "regiao_raio", "trocar_horario", "cpc_grupo"];
const IDIOMAS = { pt: ["1014", "Português"], en: ["1000", "Inglês"], es: ["1003", "Espanhol"], zh_CN: ["1017", "Chinês (simplificado)"], zh_TW: ["1018", "Chinês (tradicional)"], fr: ["1002", "Francês"], it: ["1004", "Italiano"], de: ["1001", "Alemão"] };
export const RENDA = {
  INCOME_RANGE_90_UP: "10% mais ricos", INCOME_RANGE_80_90: "11–20%", INCOME_RANGE_70_80: "21–30%", INCOME_RANGE_60_70: "31–40%",
  INCOME_RANGE_50_60: "41–50%", INCOME_RANGE_0_50: "50% de menor renda", INCOME_RANGE_UNDETERMINED: "Desconhecido"
};
const brl = (v) => "R$ " + Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const micros = (v) => String(Math.round(Number(v) * 100) * 10000);
const reais = (m) => Math.round(Number(m || 0) / 10000) / 100;
const num = (v) => String(v || "").replace(/\D/g, "");

/* ---------- Estado atual da campanha (para o "antes") ---------- */
async function estado(env, campanhaId) {
  const [c] = await gaql(env, `SELECT campaign.name, campaign.status, campaign.bidding_strategy_type, campaign.maximize_conversions.target_cpa_micros,
    campaign.target_cpa.target_cpa_micros, campaign.geo_target_type_setting.positive_geo_target_type, campaign_budget.resource_name,
    campaign_budget.amount_micros, campaign_budget.explicitly_shared FROM campaign WHERE campaign.id = ${campanhaId}`);
  if (!c) throw new Error("Campanha não encontrada na conta.");
  const sched = await gaql(env, `SELECT campaign_criterion.ad_schedule.day_of_week FROM campaign_criterion WHERE campaign.id = ${campanhaId} AND campaign_criterion.type = 'AD_SCHEDULE'`);
  const grupos = await gaql(env, `SELECT ad_group.id, ad_group.name FROM ad_group WHERE campaign.id = ${campanhaId} AND ad_group.status != 'REMOVED'`);
  const rendaRows = await gaql(env, `SELECT ad_group.id, ad_group_criterion.resource_name, ad_group_criterion.income_range.type, ad_group_criterion.negative, ad_group_criterion.bid_modifier
    FROM ad_group_criterion WHERE campaign.id = ${campanhaId} AND ad_group_criterion.type = 'INCOME_RANGE' AND ad_group_criterion.status != 'REMOVED' AND ad_group.status != 'REMOVED'`);
  const renda = {};
  rendaRows.forEach((r) => {
    const g = String(r.adGroup.id), c = r.adGroupCriterion;
    (renda[g] = renda[g] || {})[c.incomeRange.type] = { rn: c.resourceName, negativo: !!c.negative, ajuste: c.bidModifier ? Math.round((c.bidModifier - 1) * 100) : 0 };
  });
  const extra = { locais: [], negativas: [], sufixo: "" };
  try {
    const [cs] = await gaql(env, `SELECT campaign.final_url_suffix FROM campaign WHERE campaign.id = ${campanhaId}`);
    extra.sufixo = (cs && cs.campaign && cs.campaign.finalUrlSuffix) || "";
    const locs = await gaql(env, `SELECT campaign_criterion.location.geo_target_constant FROM campaign_criterion WHERE campaign.id = ${campanhaId} AND campaign_criterion.type = 'LOCATION' AND campaign_criterion.negative = FALSE AND campaign_criterion.status != 'REMOVED'`);
    extra.locais = locs.map((x) => String((x.campaignCriterion.location || {}).geoTargetConstant || "").replace(/\D/g, "")).filter(Boolean);
    const negs = await gaql(env, `SELECT campaign_criterion.keyword.text, campaign_criterion.keyword.match_type FROM campaign_criterion WHERE campaign.id = ${campanhaId} AND campaign_criterion.type = 'KEYWORD' AND campaign_criterion.negative = TRUE AND campaign_criterion.status != 'REMOVED'`);
    extra.negativas = negs.map((x) => `${String(x.campaignCriterion.keyword.text).toLowerCase()}|${x.campaignCriterion.keyword.matchType}`);
  } catch (err) { console.error("estado extra", err.message); }
  try {
    const kws = await gaql(env, `SELECT ad_group.id, ad_group_criterion.criterion_id, ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type, ad_group_criterion.status, ad_group_criterion.negative, ad_group_criterion.effective_cpc_bid_micros, ad_group_criterion.final_urls
      FROM ad_group_criterion WHERE campaign.id = ${campanhaId} AND ad_group_criterion.type = 'KEYWORD' AND ad_group_criterion.status != 'REMOVED' AND ad_group.status != 'REMOVED'`);
    extra.palavras = kws.map((x) => { const k = x.adGroupCriterion; return {
      grupo_id: String(x.adGroup.id), criterio_id: String(k.criterionId), texto: String(k.keyword.text).toLowerCase(), correspondencia: k.keyword.matchType,
      status: k.status, negativa: !!k.negative, cpc: reais(k.effectiveCpcBidMicros), url: (k.finalUrls || [])[0] || "" }; });
  } catch (err) { console.error("estado palavras", err.message); }
  return {
    ...extra,
    nome: c.campaign.name,
    lance: c.campaign.biddingStrategyType,
    cpa: c.campaign.maximizeConversions && c.campaign.maximizeConversions.targetCpaMicros ? reais(c.campaign.maximizeConversions.targetCpaMicros)
      : c.campaign.targetCpa && c.campaign.targetCpa.targetCpaMicros ? reais(c.campaign.targetCpa.targetCpaMicros) : null,
    geo: (c.campaign.geoTargetTypeSetting || {}).positiveGeoTargetType,
    orcamento: reais(c.campaignBudget && c.campaignBudget.amountMicros),
    orcamento_rn: c.campaignBudget && c.campaignBudget.resourceName,
    orcamento_compartilhado: !!(c.campaignBudget && c.campaignBudget.explicitlyShared),
    tem_horario: sched.length > 0,
    renda,
    grupos: Object.fromEntries(grupos.map((g) => [String(g.adGroup.id), g.adGroup.name]))
  };
}

/* ---------- Validação e descrição de cada item ---------- */
function limparPalavras(lista, max = 50) {
  if (!Array.isArray(lista) || !lista.length) throw new Error("Informe as palavras.");
  return lista.slice(0, max).map((p) => {
    const texto = String(p.texto || "").toLowerCase().replace(/[^\p{L}\p{N} &'.-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80);
    const correspondencia = MATCH.includes(p.correspondencia) ? p.correspondencia : "EXACT";
    if (!texto) throw new Error("Palavra vazia.");
    return { texto, correspondencia };
  });
}
// textos -> palavras-chave ativas da campanha (erro se alguma não existir)
function acharAtivas(textos, est) {
  if (!est.palavras) throw new Error("Não consegui ler as palavras-chave da campanha agora. Tente de novo.");
  const quer = limparPalavras((Array.isArray(textos) ? textos : []).map((t) => ({ texto: t }))).map((p) => p.texto);
  const ativas = est.palavras.filter((k) => !k.negativa && k.status === "ENABLED" && quer.includes(k.texto));
  const falta = quer.filter((t) => !ativas.some((k) => k.texto === t));
  if (falta.length) throw new Error("Palavra-chave ativa não encontrada na campanha: " + falta.join(", "));
  return { quer, ativas };
}
// palavras novas que uma negativa já cadastrada (na campanha ou no grupo) impediria de aparecer
function bloqueadas(palavras, grupoId, est) {
  const negs = (est.negativas || []).map((n) => { const i = n.lastIndexOf("|"); return { texto: n.slice(0, i), correspondencia: n.slice(i + 1) }; })
    .concat((est.palavras || []).filter((k) => k.negativa && k.grupo_id === grupoId));
  return palavras.filter((p) => negs.some((n) => n.correspondencia === "EXACT" ? n.texto === p.texto
    : n.correspondencia === "PHRASE" ? ` ${p.texto} `.includes(` ${n.texto} `)
    : n.texto.split(/\s+/).every((w) => p.texto.split(" ").includes(w)))).map((p) => p.texto);
}
function normalizarItem(it, est) {
  if (!it || !TIPOS.includes(it.tipo)) throw new Error("Tipo de mudança não permitido: " + (it && it.tipo));
  if (TIPOS_EXTRA.includes(it.tipo)) return normalizarExtra(it, est);
  const x = { tipo: it.tipo };
  switch (it.tipo) {
    case "adicionar_palavras":
      x.grupo_id = num(it.grupo_id) || (Object.entries(est.grupos).find(([, n]) => it.grupo && String(n).toLowerCase() === String(it.grupo).toLowerCase()) || [""])[0];
      if (!est.grupos[x.grupo_id]) throw new Error("Grupo de anúncios não encontrado nesta campanha.");
      if (it.cpc != null) {
        x.cpc = Number(String(it.cpc).replace(",", "."));
        if (!(x.cpc >= 0.1 && x.cpc <= 100)) throw new Error("CPC inválido.");
      }
      x.url = curto(it.url, 400);
      if (x.url && !/^https:\/\/[^\s]+$/.test(x.url)) throw new Error("URL da página inválida.");
      x.palavras = limparPalavras(it.palavras);
      const jaTem = x.palavras.every((p) => (est.palavras || []).some((k) => !k.negativa && k.grupo_id === x.grupo_id && k.texto === p.texto && k.correspondencia === p.correspondencia));
      x.descricao = `${jaTem ? "Ajustar" : "Adicionar"} ${x.palavras.length} palavra(s)-chave no grupo "${est.grupos[x.grupo_id]}"${x.cpc ? ` com CPC máx. ${brl(x.cpc)}` : ""}${x.url ? `, levando para ${x.url}` : ""}: ` + x.palavras.map((p) => `${p.texto} (${MATCH_PT[p.correspondencia]})`).join(", ");
      {
        const b = bloqueadas(x.palavras, x.grupo_id, est);
        if (b.length) x.descricao += ` ⚠️ Não vão aparecer enquanto houver palavra negativa bloqueando: ${b.join(", ")}`;
      }
      break;
    case "pausar_palavras":
      x.palavras = acharAtivas(it.palavras, est).quer;
      x.descricao = `Pausar ${x.palavras.length} palavra(s)-chave: ${x.palavras.join(", ")}`;
      break;
    case "cpc_palavras": {
      x.cpc = Number(String(it.cpc).replace(",", "."));
      if (!(x.cpc >= 0.1 && x.cpc <= 100)) throw new Error("CPC inválido.");
      if (est.lance !== "MANUAL_CPC") throw new Error("O lance por palavra só funciona com CPC manual.");
      const a = acharAtivas(it.palavras, est);
      x.palavras = a.quer;
      x.descricao = `Subir o CPC máx. para ${brl(x.cpc)}: ` + a.ativas.map((k) => `${k.texto} (${k.cpc >= x.cpc ? "já está em " : "hoje "}${brl(k.cpc)})`).join(", ");
      break;
    }
    case "pausar_palavra":
      x.grupo_id = num(it.grupo_id); x.criterio_id = num(it.criterio_id); x.texto = String(it.texto || "").slice(0, 80);
      if (!x.grupo_id || !x.criterio_id) throw new Error("Palavra a pausar sem identificação.");
      x.descricao = `Pausar a palavra-chave "${x.texto}"`;
      break;
    case "negativas_campanha":
      x.palavras = limparPalavras(it.palavras);
      x.descricao = `Bloquear ${x.palavras.length} pesquisa(s) na campanha: ` + x.palavras.map((p) => `${p.texto} (${MATCH_PT[p.correspondencia]})`).join(", ");
      break;
    case "presenca":
      x.antes = est.geo;
      x.descricao = `Região: ${est.geo === "PRESENCE" ? "já está em" : "“Presença ou interesse” →"} “Presença” (só quem está ou costuma estar no local)`;
      break;
    case "cpa_desejado": {
      x.valor = Number(String(it.valor).replace(",", "."));
      if (!(x.valor >= 1 && x.valor <= 5000)) throw new Error("CPA desejado inválido.");
      if (!["MAXIMIZE_CONVERSIONS", "TARGET_CPA"].includes(est.lance)) throw new Error("A campanha não usa lance por conversões (CPA desejado não se aplica).");
      x.antes = est.cpa;
      x.descricao = `CPA desejado: ${est.cpa == null ? "sem meta" : brl(est.cpa)} → ${brl(x.valor)}`;
      break;
    }
    case "orcamento":
      x.valor = Number(String(it.valor).replace(",", "."));
      if (!(x.valor >= 1 && x.valor <= 2000)) throw new Error("Orçamento inválido.");
      if (est.orcamento_compartilhado) throw new Error("O orçamento desta campanha é compartilhado com outras; altere no Google Ads.");
      x.antes = est.orcamento;
      x.descricao = `Orçamento diário: ${brl(est.orcamento)} → ${brl(x.valor)}`;
      break;
    case "renda_familiar": {
      x.faixas = {};
      for (const [k, v] of Object.entries(it.faixas || {})) {
        if (!RENDA[k]) throw new Error("Faixa de renda desconhecida: " + k);
        if (v === "excluir") {
          if (k === "INCOME_RANGE_UNDETERMINED") throw new Error("A faixa “Desconhecido” não pode ser excluída (tem muita gente qualificada ali).");
          x.faixas[k] = "excluir";
        } else if (v === "incluir") x.faixas[k] = "incluir";
        else {
          const pct = Math.round(Number(v));
          if (!(pct >= -90 && pct <= 300)) throw new Error("Ajuste de lance deve ficar entre −90% e +300%.");
          if (est.lance && est.lance !== "MANUAL_CPC") throw new Error("Ajuste de lance por renda só funciona com CPC manual; com lance automático use incluir/excluir.");
          x.faixas[k] = pct;
        }
      }
      if (!Object.keys(x.faixas).length) throw new Error("Informe as faixas de renda.");
      const agora = Object.values(est.renda || {})[0] || {};
      x.descricao = "Renda familiar (todos os grupos): " + Object.entries(x.faixas).map(([k, v]) => {
        const a = agora[k];
        const antes = !a ? "?" : a.negativo ? "excluída" : a.ajuste ? `incluída (${a.ajuste > 0 ? "+" : ""}${a.ajuste}%)` : "incluída";
        const depois = v === "excluir" ? "excluída" : v === "incluir" ? "incluída" : `incluída (${v > 0 ? "+" : ""}${v}%)`;
        return `${RENDA[k]}: ${antes} → ${depois}`;
      }).join(" · ");
      break;
    }
    case "horario": {
      x.dias = (Array.isArray(it.dias) && it.dias.length ? it.dias : DIAS).filter((d) => DIAS.includes(d));
      x.inicio = Math.trunc(Number(it.inicio)); x.fim = Math.trunc(Number(it.fim));
      if (!x.dias.length || !(x.inicio >= 0 && x.inicio < 24) || !(x.fim > x.inicio && x.fim <= 24)) throw new Error("Horário inválido.");
      if (est.tem_horario) throw new Error("A campanha já tem programação de horário; ajuste no Google Ads.");
      x.descricao = `Horário dos anúncios: 24 h → ${x.dias.length === 7 ? "todos os dias" : x.dias.map((d) => DIA_PT[d]).join(", ")}, das ${x.inicio}h às ${x.fim}h`;
      break;
    }
  }
  return x;
}

/* ---------- Criar campanha de pesquisa (nasce PAUSADA) ----------
 * { tipo: "criar_campanha", nome, orcamento, lance: "MAXIMIZE_CONVERSIONS"|"MANUAL_CPC"|"TARGET_IMPRESSION_SHARE", cpa_desejado?,
 *   topo_pct? (TARGET_IMPRESSION_SHARE: % das buscas em 1º lugar, padrão 80), cpc_teto? (TARGET_IMPRESSION_SHARE: CPC máximo),
 *   idiomas?: ["pt", "en", ...] (padrão só português),
 *   locais: ["Rio de Janeiro", "1001773", ...], presenca: true, horario?: { inicio, fim, dias? },
 *   negativas?: [{ texto, correspondencia }], url_sufixo?,
 *   grupos: [{ nome, cpc?, palavras: [{ texto, correspondencia }],
 *              anuncio: { titulos: [3-15, até 30 letras], descricoes: [2-4, até 90], url_final, caminho1?, caminho2? } }] } */
const curto = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
const aspas = (v) => String(v).replace(/\\/g, "").replace(/'/g, "\\'");
async function resolverLocais(env, locais) {
  if (!Array.isArray(locais) || !locais.length) throw new Error("Informe a região (ex.: Rio de Janeiro).");
  const out = [];
  for (const l of locais.slice(0, 20)) {
    const id = num(l);
    const q = id && String(l).trim() === id
      ? `SELECT geo_target_constant.id, geo_target_constant.canonical_name, geo_target_constant.target_type FROM geo_target_constant WHERE geo_target_constant.id = ${id}`
      : `SELECT geo_target_constant.id, geo_target_constant.canonical_name, geo_target_constant.target_type FROM geo_target_constant WHERE geo_target_constant.name = '${aspas(curto(l, 80))}' AND geo_target_constant.country_code = 'BR' AND geo_target_constant.status = 'ENABLED'`;
    let rs = await gaql(env, q);
    if (!rs.length && !(id && String(l).trim() === id)) {
      // o Google cadastra muitos nomes sem acento ("Sao Paulo", "Brasilia")
      const semAcento = curto(l, 80).normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      if (semAcento !== curto(l, 80)) rs = await gaql(env, q.replace(`'${aspas(curto(l, 80))}'`, `'${aspas(semAcento)}'`));
    }
    const ordem = ["City", "Neighborhood", "State", "Municipality", "Region", "Country"];
    rs.sort((a, b) => (ordem.indexOf(a.geoTargetConstant.targetType) + 99) % 99 - (ordem.indexOf(b.geoTargetConstant.targetType) + 99) % 99);
    if (!rs.length) throw new Error(`Região não encontrada no Google: "${l}".`);
    out.push({ id: String(rs[0].geoTargetConstant.id), nome: rs[0].geoTargetConstant.canonicalName });
  }
  return out;
}
async function normalizarCriacao(env, it) {
  const x = { tipo: "criar_campanha" };
  x.nome = curto(it.nome, 120);
  if (x.nome.length < 3) throw new Error("Informe o nome da campanha.");
  x.orcamento = Number(String(it.orcamento).replace(",", "."));
  if (!(x.orcamento >= 1 && x.orcamento <= 2000)) throw new Error("Orçamento inválido.");
  x.lance = ["MANUAL_CPC", "TARGET_IMPRESSION_SHARE"].includes(it.lance) ? it.lance : "MAXIMIZE_CONVERSIONS";
  if (x.lance === "TARGET_IMPRESSION_SHARE") {
    x.topo_pct = it.topo_pct == null || it.topo_pct === "" ? 80 : Number(String(it.topo_pct).replace(",", "."));
    if (!(x.topo_pct >= 10 && x.topo_pct <= 100)) throw new Error("Parcela de impressões desejada inválida (10 a 100%).");
    x.cpc_teto = Number(String(it.cpc_teto).replace(",", "."));
    if (!(x.cpc_teto >= 0.1 && x.cpc_teto <= 100)) throw new Error("Informe o CPC máximo (teto) da parcela de impressões.");
  }
  x.idiomas = (Array.isArray(it.idiomas) && it.idiomas.length ? it.idiomas : ["pt"]).filter((c) => IDIOMAS[c]);
  if (!x.idiomas.length) x.idiomas = ["pt"];
  if (x.lance === "MAXIMIZE_CONVERSIONS" && it.cpa_desejado != null && it.cpa_desejado !== "") {
    x.cpa_desejado = Number(String(it.cpa_desejado).replace(",", "."));
    if (!(x.cpa_desejado >= 1 && x.cpa_desejado <= 5000)) throw new Error("CPA desejado inválido.");
  }
  x.presenca = it.presenca !== false;
  x.locais = it.locais && it.locais[0] && it.locais[0].id ? it.locais : await resolverLocais(env, it.locais);
  if (it.horario) {
    const h = it.horario;
    x.horario = { dias: (Array.isArray(h.dias) && h.dias.length ? h.dias : DIAS).filter((d) => DIAS.includes(d)), inicio: Math.trunc(Number(h.inicio)), fim: Math.trunc(Number(h.fim)) };
    if (!x.horario.dias.length || !(x.horario.inicio >= 0 && x.horario.inicio < 24) || !(x.horario.fim > x.horario.inicio && x.horario.fim <= 24)) throw new Error("Horário inválido.");
  }
  x.negativas = Array.isArray(it.negativas) && it.negativas.length ? limparPalavras(it.negativas, 300) : [];
  x.url_sufixo = curto(it.url_sufixo || "utm_source=google&utm_medium=cpc&utm_campaign={campaignid}&utm_content={adgroupid}&utm_term={keyword}", 250);
  if (!Array.isArray(it.grupos) || !it.grupos.length || it.grupos.length > 10) throw new Error("Informe de 1 a 10 grupos de anúncios.");
  x.grupos = it.grupos.map((g, gi) => {
    const nome = curto(g.nome, 80) || `Grupo ${gi + 1}`;
    const lista = Array.isArray(g.anuncios) && g.anuncios.length ? g.anuncios : [g.anuncio || {}];
    if (lista.length > 3) throw new Error(`No máximo 3 anúncios por grupo ("${nome}").`);
    const anuncios = lista.map((a, ai) => {
      const rot = lista.length > 1 ? `O anúncio ${ai + 1} do grupo "${nome}"` : `O anúncio do grupo "${nome}"`;
      const titulos = (a.titulos || []).map((t) => curto(t, 40)).filter(Boolean);
      const descricoes = (a.descricoes || []).map((t) => curto(t, 100)).filter(Boolean);
      titulos.forEach((t) => { if (t.length > 30) throw new Error(`Título com mais de 30 letras no grupo "${nome}": ${t}`); });
      descricoes.forEach((t) => { if (t.length > 90) throw new Error(`Descrição com mais de 90 letras no grupo "${nome}": ${t}`); });
      if (titulos.length < 3 || titulos.length > 15) throw new Error(`${rot} precisa de 3 a 15 títulos.`);
      if (descricoes.length < 2 || descricoes.length > 4) throw new Error(`${rot} precisa de 2 a 4 descrições.`);
      const url = curto(a.url_final, 400);
      if (!/^https:\/\/[^\s]+$/.test(url)) throw new Error(`URL final inválida no grupo "${nome}".`);
      return { titulos, descricoes, url_final: url, caminho1: curto(a.caminho1, 15), caminho2: curto(a.caminho2, 15) };
    });
    const cpc = g.cpc != null && g.cpc !== "" ? Number(String(g.cpc).replace(",", ".")) : null;
    if (x.lance === "MANUAL_CPC" && !(cpc >= 0.1 && cpc <= 100)) throw new Error(`Informe o CPC máximo do grupo "${nome}".`);
    return { nome, cpc, palavras: limparPalavras(g.palavras), anuncios };
  });
  const nPal = x.grupos.reduce((t, g) => t + g.palavras.length, 0);
  x.descricao = `Criar a campanha de pesquisa “${x.nome}” (nasce PAUSADA): orçamento ${brl(x.orcamento)}/dia · ` +
    (x.lance === "MANUAL_CPC" ? "CPC manual" : x.lance === "TARGET_IMPRESSION_SHARE" ? `Parcela de impressões desejada: ${x.topo_pct}% no topo absoluto (1º lugar), CPC máx. ${brl(x.cpc_teto)}` : "Maximizar conversões" + (x.cpa_desejado ? ` com CPA desejado de ${brl(x.cpa_desejado)}` : "")) +
    ` · idiomas: ${x.idiomas.map((c) => IDIOMAS[c][1]).join(", ")}` +
    ` · região: ${x.locais.map((l) => l.nome.split(",")[0]).join(", ")} (${x.presenca ? "presença" : "presença ou interesse"})` +
    ` · ${x.grupos.length} grupo(s), ${nPal} palavra(s), ${x.grupos.reduce((t, g) => t + g.anuncios.length, 0)} anúncio(s)` +
    (x.negativas.length ? ` · ${x.negativas.length} pesquisa(s) bloqueada(s)` : "") +
    (x.horario ? ` · ${x.horario.dias.length === 7 ? "todos os dias" : x.horario.dias.map((d) => DIA_PT[d]).join(", ")}, das ${x.horario.inicio}h às ${x.horario.fim}h` : " · 24 h");
  x.detalhes = x.grupos.map((g) => `Grupo “${g.nome}”${g.cpc ? ` (CPC máx. ${brl(g.cpc)})` : ""}\n  Palavras: ${g.palavras.map((p) => `${p.texto} (${MATCH_PT[p.correspondencia]})`).join(", ")}\n` + g.anuncios.map((a, ai) => (g.anuncios.length > 1 ? `  Anúncio ${ai + 1}:\n` : "") + txtAnuncio(a)).join("\n")).join("\n") +
    (x.negativas.length ? `\nBloqueadas: ${x.negativas.map((p) => p.texto).join(", ")}` : "") + `\nRegião: ${x.locais.map((l) => l.nome).join("; ")}`;
  return x;
}
function operacoesCriacao(env, x) {
  const cid = customerId(env);
  const budget = `customers/${cid}/campaignBudgets/-1`, camp = `customers/${cid}/campaigns/-2`;
  const ops = [];
  ops.push({ campaignBudgetOperation: { create: { resourceName: budget, name: `${x.nome} · ${new Date().toISOString().slice(0, 16)}`, amountMicros: micros(x.orcamento), deliveryMethod: "STANDARD", explicitlyShared: false } } });
  const c = {
    resourceName: camp, name: x.nome, status: "PAUSED", advertisingChannelType: "SEARCH", campaignBudget: budget,
    networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: false, targetPartnerSearchNetwork: false },
    geoTargetTypeSetting: { positiveGeoTargetType: x.presenca ? "PRESENCE" : "PRESENCE_OR_INTEREST" },
    containsEuPoliticalAdvertising: "DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING",
    finalUrlSuffix: x.url_sufixo
  };
  if (x.lance === "MANUAL_CPC") c.manualCpc = {};
  else if (x.lance === "TARGET_IMPRESSION_SHARE") c.targetImpressionShare = { location: "ABSOLUTE_TOP_OF_PAGE", locationFractionMicros: String(Math.round(x.topo_pct * 10000)), cpcBidCeilingMicros: micros(x.cpc_teto) };
  else c.maximizeConversions = x.cpa_desejado ? { targetCpaMicros: micros(x.cpa_desejado) } : {};
  ops.push({ campaignOperation: { create: c } });
  x.locais.forEach((l) => ops.push({ campaignCriterionOperation: { create: { campaign: camp, location: { geoTargetConstant: `geoTargetConstants/${l.id}` } } } }));
  (x.idiomas || ["pt"]).forEach((c) => ops.push({ campaignCriterionOperation: { create: { campaign: camp, language: { languageConstant: `languageConstants/${IDIOMAS[c][0]}` } } } }));
  if (x.horario) x.horario.dias.forEach((d) => ops.push({ campaignCriterionOperation: { create: { campaign: camp, adSchedule: { dayOfWeek: d, startHour: x.horario.inicio, startMinute: "ZERO", endHour: x.horario.fim, endMinute: "ZERO" } } } }));
  x.negativas.forEach((p) => ops.push({ campaignCriterionOperation: { create: { campaign: camp, negative: true, keyword: { text: p.texto, matchType: p.correspondencia } } } }));
  x.grupos.forEach((g, gi) => {
    const ag = `customers/${cid}/adGroups/-${gi + 3}`;
    const agc = { resourceName: ag, campaign: camp, name: g.nome, status: "ENABLED", type: "SEARCH_STANDARD" };
    if (g.cpc) agc.cpcBidMicros = micros(g.cpc);
    ops.push({ adGroupOperation: { create: agc } });
    g.palavras.forEach((p) => ops.push({ adGroupCriterionOperation: { create: { adGroup: ag, status: "ENABLED", keyword: { text: p.texto, matchType: p.correspondencia } } } }));
    g.anuncios.forEach((a) => {
      const rsa = { headlines: a.titulos.map((t) => ({ text: t })), descriptions: a.descricoes.map((t) => ({ text: t })) };
      if (a.caminho1) rsa.path1 = a.caminho1;
      if (a.caminho1 && a.caminho2) rsa.path2 = a.caminho2;
      ops.push({ adGroupAdOperation: { create: { adGroup: ag, status: "ENABLED", ad: { finalUrls: [a.url_final], responsiveSearchAd: rsa } } } });
    });
  });
  return ops;
}

function operacoesRenda(env, it, est) {
  const cid = customerId(env), ops = [];
  for (const gid of Object.keys(est.grupos)) {
    const atual = (est.renda || {})[gid] || {};
    const ag = `customers/${cid}/adGroups/${gid}`;
    for (const [tipo, alvo] of Object.entries(it.faixas)) {
      const a = atual[tipo];
      const querNeg = alvo === "excluir";
      const mod = typeof alvo === "number" ? String(Math.round((1 + alvo / 100) * 100) / 100) : null;
      if (a && a.negativo === querNeg) {
        if (mod != null) ops.push({ adGroupCriterionOperation: { update: { resourceName: a.rn, bidModifier: Number(mod) }, updateMask: "bid_modifier" } });
        continue;
      }
      if (a) ops.push({ adGroupCriterionOperation: { remove: a.rn } });
      const c = { adGroup: ag, incomeRange: { type: tipo }, status: "ENABLED" };
      if (querNeg) c.negative = true; else if (mod != null) c.bidModifier = Number(mod);
      ops.push({ adGroupCriterionOperation: { create: c } });
    }
  }
  return ops;
}

/* ---------- Operações da API para cada item ---------- */
function operacoes(env, campanhaId, it, est) {
  const cid = customerId(env);
  const camp = `customers/${cid}/campaigns/${campanhaId}`;
  switch (it.tipo) {
    case "adicionar_palavras":
      return ["adGroupCriteria", it.palavras.map((p) => {
        const lance = { ...(it.cpc ? { cpcBidMicros: micros(it.cpc) } : {}), ...(it.url ? { finalUrls: [it.url] } : {}) };
        const ja = (est.palavras || []).find((k) => !k.negativa && k.grupo_id === it.grupo_id && k.texto === p.texto && k.correspondencia === p.correspondencia);
        if (!ja) return { create: { adGroup: `customers/${cid}/adGroups/${it.grupo_id}`, status: "ENABLED", keyword: { text: p.texto, matchType: p.correspondencia }, ...lance } };
        if (ja.status === "ENABLED" && (!it.cpc || ja.cpc === it.cpc) && (!it.url || ja.url === it.url)) return null;
        return { update: { resourceName: `customers/${cid}/adGroupCriteria/${ja.grupo_id}~${ja.criterio_id}`, status: "ENABLED", ...lance }, updateMask: ["status", it.cpc && "cpc_bid_micros", it.url && "final_urls"].filter(Boolean).join(",") };
      }).filter(Boolean)];
    case "pausar_palavras":
      return ["adGroupCriteria", acharAtivas(it.palavras, est).ativas.map((k) => ({ update: { resourceName: `customers/${cid}/adGroupCriteria/${k.grupo_id}~${k.criterio_id}`, status: "PAUSED" }, updateMask: "status" }))];
    case "cpc_palavras":
      return ["adGroupCriteria", acharAtivas(it.palavras, est).ativas.filter((k) => k.cpc < it.cpc)
        .map((k) => ({ update: { resourceName: `customers/${cid}/adGroupCriteria/${k.grupo_id}~${k.criterio_id}`, cpcBidMicros: micros(it.cpc) }, updateMask: "cpc_bid_micros" }))];
    case "pausar_palavra":
      return ["adGroupCriteria", [{ update: { resourceName: `customers/${cid}/adGroupCriteria/${it.grupo_id}~${it.criterio_id}`, status: "PAUSED" }, updateMask: "status" }]];
    case "negativas_campanha": {
      const ja = new Set(est.negativas || []);
      return ["campaignCriteria", it.palavras.filter((p) => !ja.has(`${p.texto}|${p.correspondencia}`))
        .map((p) => ({ create: { campaign: camp, negative: true, keyword: { text: p.texto, matchType: p.correspondencia } } }))];
    }
    case "presenca":
      return ["campaigns", [{ update: { resourceName: camp, geoTargetTypeSetting: { positiveGeoTargetType: "PRESENCE" } }, updateMask: "geo_target_type_setting.positive_geo_target_type" }]];
    case "cpa_desejado":
      return est.lance === "TARGET_CPA"
        ? ["campaigns", [{ update: { resourceName: camp, targetCpa: { targetCpaMicros: micros(it.valor) } }, updateMask: "target_cpa.target_cpa_micros" }]]
        : ["campaigns", [{ update: { resourceName: camp, maximizeConversions: { targetCpaMicros: micros(it.valor) } }, updateMask: "maximize_conversions.target_cpa_micros" }]];
    case "orcamento":
      return ["campaignBudgets", [{ update: { resourceName: est.orcamento_rn, amountMicros: micros(it.valor) }, updateMask: "amount_micros" }]];
    case "horario":
      return ["campaignCriteria", it.dias.map((d) => ({ create: { campaign: camp, adSchedule: {
        dayOfWeek: d, startHour: it.inicio, startMinute: "ZERO", endHour: it.fim, endMinute: "ZERO" } } }))];
  }
  throw new Error("Tipo desconhecido.");
}


/* ---------- Mudanças na campanha existente: grupos, anúncios, regiões, extensões, lance, publicar ---------- */
function validarAnuncio(a, onde) {
  a = a || {};
  const titulos = (a.titulos || []).map((t) => curto(t, 40)).filter(Boolean);
  const descricoes = (a.descricoes || []).map((t) => curto(t, 100)).filter(Boolean);
  titulos.forEach((t) => { if (t.length > 30) throw new Error(`Título com mais de 30 letras (${onde}): ${t}`); });
  descricoes.forEach((t) => { if (t.length > 90) throw new Error(`Descrição com mais de 90 letras (${onde}): ${t}`); });
  if (titulos.length < 3 || titulos.length > 15) throw new Error(`O anúncio (${onde}) precisa de 3 a 15 títulos.`);
  if (new Set(titulos.map((t) => t.toLowerCase())).size !== titulos.length) throw new Error(`Títulos repetidos no anúncio (${onde}).`);
  if (descricoes.length < 2 || descricoes.length > 4) throw new Error(`O anúncio (${onde}) precisa de 2 a 4 descrições.`);
  const url = curto(a.url_final, 400);
  if (!/^https:\/\/[^\s]+$/.test(url)) throw new Error(`URL final inválida (${onde}).`);
  return { titulos, descricoes, url_final: url, caminho1: curto(a.caminho1, 15), caminho2: curto(a.caminho2, 15) };
}
const txtAnuncio = (a) => `  Títulos: ${a.titulos.join(" | ")}\n  Descrições: ${a.descricoes.join(" | ")}\n  Página: ${a.url_final}${a.caminho1 ? ` (/${a.caminho1}${a.caminho2 ? "/" + a.caminho2 : ""})` : ""}`;
const rsa = (a) => {
  const x = { headlines: a.titulos.map((t) => ({ text: t })), descriptions: a.descricoes.map((t) => ({ text: t })) };
  if (a.caminho1) x.path1 = a.caminho1;
  if (a.caminho1 && a.caminho2) x.path2 = a.caminho2;
  return x;
};
const LANCE_PT = { MAXIMIZE_CONVERSIONS: "Maximizar conversões", TARGET_CPA: "CPA desejado", MANUAL_CPC: "CPC manual", TARGET_SPEND: "Maximizar cliques", MAXIMIZE_CONVERSION_VALUE: "Maximizar valor da conversão", TARGET_ROAS: "ROAS desejado" };
const semBarra = (u) => String(u || "").split("#")[0].split("?")[0].replace(/\/+$/, "").toLowerCase();
const lista = (v, max) => (Array.isArray(v) ? v : []).map((x) => curto(x, 400)).filter(Boolean).slice(0, max);

const validarSitelinks = (sitelinks) => {
  return (Array.isArray(sitelinks) ? sitelinks : []).slice(0, 20).map((s) => {
    const o = { texto: curto(s.texto, 30), d1: curto(s.d1, 40), d2: curto(s.d2, 40), url: curto(s.url, 400) };
    if (!o.texto || o.texto.length > 25) throw new Error(`Sitelink com texto vazio ou acima de 25 letras: ${o.texto}`);
    if (o.d1.length > 35 || o.d2.length > 35 || (!!o.d1 !== !!o.d2)) throw new Error(`Descrições do sitelink “${o.texto}” precisam ter até 35 letras (as duas ou nenhuma).`);
    if (!/^https:\/\/[^\s]+$/.test(o.url)) throw new Error(`URL inválida no sitelink “${o.texto}”.`);
    return o;
  });
};
function normalizarExtra(it, est) {
  const x = { tipo: it.tipo };
  const nomesGrupos = Object.values((est && est.grupos) || {}).map((n) => String(n).toLowerCase());
  switch (it.tipo) {
    case "criar_grupo": {
      x.nome = curto(it.nome, 80);
      if (x.nome.length < 2) throw new Error("Informe o nome do grupo.");
      if (est && est.grupos && nomesGrupos.includes(x.nome.toLowerCase())) throw new Error(`Já existe um grupo chamado “${x.nome}” nesta campanha.`);
      x.cpc = it.cpc != null && it.cpc !== "" ? Number(String(it.cpc).replace(",", ".")) : null;
      if (x.cpc != null && !(x.cpc >= 0.1 && x.cpc <= 100)) throw new Error(`CPC inválido no grupo “${x.nome}”.`);
      x.palavras = limparPalavras(it.palavras);
      x.negativas = Array.isArray(it.negativas) && it.negativas.length ? limparPalavras(it.negativas) : [];
      x.anuncio = validarAnuncio(it.anuncio, `grupo “${x.nome}”`);
      x.descricao = `Criar o grupo “${x.nome}” (PAUSADO): ${x.palavras.length} palavra(s)-chave e 1 anúncio` + (x.negativas.length ? `, ${x.negativas.length} bloqueio(s)` : "") + (x.cpc ? ` · CPC máx. ${brl(x.cpc)}` : "");
      x.detalhes = `Palavras: ${x.palavras.map((p) => `${p.texto} (${MATCH_PT[p.correspondencia]})`).join(", ")}\n` + txtAnuncio(x.anuncio).replace(/^  /gm, "") +
        (x.negativas.length ? `\nBloqueadas neste grupo: ${x.negativas.map((p) => p.texto).join(", ")}` : "");
      break;
    }
    case "novo_anuncio":
      x.anuncio = validarAnuncio(it.anuncio, "anúncio novo");
      x.exceto = lista(it.exceto, 30);
      x.substituir = !!it.substituir;
      x.ativo = !!it.ativo;
      x.se_faltar = !!it.se_faltar; // não repete se o grupo já tem anúncio ativo para a mesma página
      x.grupos = lista(it.grupos, 30);
      if (x.grupos.length && est && est.grupos) {
        const tem = new Set(Object.values(est.grupos).map((n) => String(n).toLowerCase()));
        const falta = x.grupos.filter((g) => !tem.has(g.toLowerCase()));
        if (falta.length) throw new Error(`Grupo não encontrado na campanha: ${falta.join(", ")}`);
      }
      x.descricao = x.grupos.length
        ? `Criar 1 anúncio novo ${x.substituir ? "ATIVO (pausando o atual)" : x.ativo ? "ATIVO (o atual continua rodando)" : "(PAUSADO)"} só no grupo ${x.grupos.map((g) => `“${g}”`).join(", ")}, levando para ${x.anuncio.url_final}`
        : x.ativo && !x.substituir
        ? `Criar 1 anúncio novo ATIVO (os anúncios atuais continuam rodando), levando para ${x.anuncio.url_final}`
        : x.substituir
        ? `Trocar o anúncio: criar 1 anúncio novo ATIVO em cada grupo e pausar os anúncios atuais, levando para ${x.anuncio.url_final}`
        : `Criar 1 anúncio novo (PAUSADO) em cada grupo que já existe, levando para ${x.anuncio.url_final}`;
      x.detalhes = txtAnuncio(x.anuncio).replace(/^  /gm, "") + (x.exceto.length ? `\nNão entra nos grupos: ${x.exceto.join(", ")}` : "");
      break;
    case "trocar_anuncios":
      x.grupo = curto(it.grupo, 80);
      if (est && est.grupos && !Object.values(est.grupos).some((n) => String(n).toLowerCase() === x.grupo.toLowerCase())) throw new Error(`Grupo não encontrado na campanha: ${x.grupo}`);
      x.anuncios = (Array.isArray(it.anuncios) ? it.anuncios : []).map((a, i) => validarAnuncio(a, `anúncio ${i + 1} do grupo ${x.grupo}`));
      if (!x.anuncios.length || x.anuncios.length > 3) throw new Error("Informe de 1 a 3 anúncios (o Google aceita até 3 ativos por grupo).");
      x.descricao = `Trocar os anúncios do grupo “${x.grupo}”: pausar os atuais e criar ${x.anuncios.length} novo(s), já ATIVO(S)`;
      x.detalhes = x.anuncios.map((a, i) => `ANÚNCIO ${i + 1}\nTítulos:\n${a.titulos.map((t) => "  " + t).join("\n")}\nDescrições:\n${a.descricoes.map((t) => "  " + t).join("\n")}\nPágina: ${a.url_final}`).join("\n\n");
      break;
    case "adicionar_locais":
      x.locais = (Array.isArray(it.locais) ? it.locais : []).slice(0, 20).map((l) => (l && l.id ? { id: num(l.id), nome: curto(l.nome, 120) } : curto(l, 80))).filter(Boolean);
      if (!x.locais.length) throw new Error("Informe as regiões.");
      x.descricao = `Anunciar também em: ${x.locais.map((l) => (l.nome || l).split(",")[0]).join(", ")} (as regiões atuais continuam)`;
      break;
    case "extensoes": {
      x.sitelinks = validarSitelinks(it.sitelinks);
      x.destaques = lista(it.destaques, 20);
      x.destaques.forEach((t) => { if (t.length > 25) throw new Error(`Frase de destaque acima de 25 letras: ${t}`); });
      if (it.snippet && Array.isArray(it.snippet.valores) && it.snippet.valores.length) {
        x.snippet = { cabecalho: curto(it.snippet.cabecalho, 40), valores: lista(it.snippet.valores, 10) };
        if (x.snippet.valores.length < 3) throw new Error("O snippet precisa de pelo menos 3 valores.");
        x.snippet.valores.forEach((v) => { if (v.length > 25) throw new Error(`Valor do snippet acima de 25 letras: ${v}`); });
      }
      x.telefone = num(it.telefone).replace(/^55(?=\d{10,11}$)/, "");
      if (x.telefone && !/^\d{10,11}$/.test(x.telefone)) throw new Error("Telefone inválido.");
      const partes = [x.sitelinks.length && `${x.sitelinks.length} sitelink(s)`, x.destaques.length && `${x.destaques.length} frase(s) de destaque`, x.snippet && `snippet “${x.snippet.cabecalho}”`, x.telefone && "telefone"].filter(Boolean);
      if (!partes.length) throw new Error("Informe ao menos uma extensão.");
      x.descricao = `Criar extensões na campanha (PAUSADAS): ${partes.join(", ")}`;
      x.detalhes = [x.sitelinks.map((s) => `Sitelink: ${s.texto}${s.d1 ? ` — ${s.d1} / ${s.d2}` : ""} → ${s.url}`).join("\n"),
        x.destaques.length && `Destaques: ${x.destaques.join(" · ")}`, x.snippet && `Snippet ${x.snippet.cabecalho}: ${x.snippet.valores.join(", ")}`,
        x.telefone && `Telefone: (${x.telefone.slice(0, 2)}) ${x.telefone.slice(2)}`].filter(Boolean).join("\n");
      break;
    }
    case "sitelinks_grupo": {
      x.grupo = curto(it.grupo, 80);
      if (est && est.grupos && !nomesGrupos.includes(x.grupo.toLowerCase())) throw new Error(`Grupo não encontrado na campanha: ${x.grupo}`);
      x.sitelinks = validarSitelinks(it.sitelinks);
      if (!x.sitelinks.length) throw new Error("Informe os sitelinks.");
      x.descricao = `Criar ${x.sitelinks.length} sitelinks ATIVOS só no grupo “${x.grupo}”: ${x.sitelinks.map((s) => s.texto).join(" · ")}`;
      x.detalhes = x.sitelinks.map((s) => `${s.texto}${s.d1 ? `\n  ${s.d1}\n  ${s.d2}` : ""}\n  ${s.url}`).join("\n\n");
      break;
    }
    case "sufixo_url":
      x.sufixo = curto(it.sufixo, 250).replace(/^\?/, "");
      if (!x.sufixo || /\s/.test(x.sufixo)) throw new Error("Sufixo de URL inválido.");
      x.descricao = `Sufixo do URL final da campanha: ${est && est.nome ? `“${est.sufixo || "nenhum"}” → ` : ""}“${x.sufixo}”`;
      break;
    case "lance_cliques":
      x.cpc_max = Number(String(it.cpc_max).replace(",", "."));
      if (!(x.cpc_max >= 0.1 && x.cpc_max <= 100)) throw new Error("CPC máximo inválido.");
      x.descricao = `Estratégia de lance: ${est && est.lance ? (LANCE_PT[est.lance] || est.lance) + " → " : ""}Maximizar cliques com CPC máximo de ${brl(x.cpc_max)}`;
      break;
    case "presenca_interesse":
      x.antes = est && est.geo;
      x.descricao = `Região: ${est && est.geo ? (est.geo === "PRESENCE" ? "“Presença” → " : est.geo === "PRESENCE_OR_INTEREST" ? "já está em " : "") : ""}“Presença ou interesse” (inclui quem está em outros lugares e pesquisa ou demonstra interesse pelas regiões da campanha)`;
      break;
    case "publicos_observacao": {
      const lim = (arr, comTipo) => (Array.isArray(arr) ? arr : []).slice(0, 20).map((g) => {
        const o = { nome: curto(g.nome || g.busca, 80), busca: curto(g.busca || g.nome, 60).replace(/[%'\\]/g, "") };
        if (comTipo) o.tipo = ["IN_MARKET", "AFFINITY"].includes(g.tipo) ? g.tipo : "AFFINITY";
        if (!o.busca) throw new Error("Segmento sem nome.");
        return o;
      });
      x.segmentos = lim(it.segmentos, true);
      x.listas = lim(it.listas, false);
      x.personalizados = lim(it.personalizados, false);
      if (!x.segmentos.length && !x.listas.length && !x.personalizados.length) throw new Error("Informe ao menos um público.");
      const TIPO_PT = { IN_MARKET: "no mercado", AFFINITY: "afinidade" };
      x.descricao = `Públicos em OBSERVAÇÃO (não restringem quem vê o anúncio): ` + [
        x.segmentos.map((g) => `${g.nome} (${TIPO_PT[g.tipo]})`).join(", "),
        x.listas.length && x.listas.map((g) => `${g.nome} (seus dados)`).join(", "),
        x.personalizados.length && x.personalizados.map((g) => `${g.nome} (personalizado)`).join(", ")].filter(Boolean).join(", ");
      x.detalhes = "Procurados pelo nome na hora de aplicar. O que não existir na conta ou no Google é pulado (veja o resultado). A campanha passa a usar públicos em modo observação.";
      break;
    }
    case "idiomas":
      x.codigos = (Array.isArray(it.codigos) ? it.codigos : []).filter((c) => IDIOMAS[c]);
      if (!x.codigos.length) throw new Error("Informe os idiomas (pt, en, es, zh_CN…).");
      x.descricao = `Idiomas: somar ${x.codigos.map((c) => IDIOMAS[c][1]).join(", ")} aos idiomas atuais da campanha`;
      break;
    case "conversoes_principal":
      x.prefixo = curto(it.prefixo || "CRM_", 20);
      x.principais = lista(it.principais, 20);
      x.descricao = `Conversões (vale para a conta toda): as ações que começam com “${x.prefixo}” (etapas do CRM) ficam SECUNDÁRIAS` +
        (x.principais.length ? `; ficam PRINCIPAIS: ${x.principais.join(", ")}` : "; as demais não são alteradas") + ". O resultado mostra como cada ação ficou.";
      break;
    case "parcela_impressoes":
      x.topo_pct = it.topo_pct == null || it.topo_pct === "" ? 80 : Number(String(it.topo_pct).replace(",", "."));
      if (!(x.topo_pct >= 10 && x.topo_pct <= 100)) throw new Error("Parcela de impressões desejada inválida (10 a 100%).");
      x.cpc_teto = Number(String(it.cpc_teto).replace(",", "."));
      if (!(x.cpc_teto >= 0.1 && x.cpc_teto <= 100)) throw new Error("CPC máximo (teto) inválido.");
      if (est && est.lance && est.lance !== "TARGET_IMPRESSION_SHARE") throw new Error("A campanha não usa Parcela de impressões desejada.");
      x.descricao = `Parcela de impressões desejada: ${x.topo_pct}% no topo absoluto (1º lugar), CPC máximo ${brl(x.cpc_teto)}`;
      break;
    case "regiao_raio": {
      x.nome = curto(it.nome, 120) || "ponto escolhido";
      x.lat = Number(it.lat); x.lng = Number(it.lng); x.raio_km = Number(String(it.raio_km).replace(",", "."));
      if (!(x.lat >= -34 && x.lat <= 6 && x.lng >= -74 && x.lng <= -34)) throw new Error("Coordenadas inválidas.");
      if (!(x.raio_km >= 1 && x.raio_km <= 100)) throw new Error("Raio inválido (1 a 100 km).");
      x.descricao = `Região: trocar ${est && est.locais ? `as ${est.locais.length} região(ões) atuais` : "as regiões atuais"} por um raio de ${String(x.raio_km).replace(".", ",")} km em volta de ${x.nome}`;
      break;
    }
    case "trocar_horario":
      x.dias = (Array.isArray(it.dias) && it.dias.length ? it.dias : DIAS).filter((d) => DIAS.includes(d));
      x.inicio = Math.trunc(Number(it.inicio)); x.fim = Math.trunc(Number(it.fim));
      if (!x.dias.length || !(x.inicio >= 0 && x.inicio < 24) || !(x.fim > x.inicio && x.fim <= 24)) throw new Error("Horário inválido.");
      x.descricao = `Horário dos anúncios: ${est && est.tem_horario ? "programação atual → " : ""}${x.dias.length === 7 ? "todos os dias" : x.dias.map((d) => DIA_PT[d]).join(", ")}, das ${x.inicio}h às ${x.fim}h`;
      break;
    case "cpc_grupo":
      x.grupo_id = num(it.grupo_id);
      if (est && est.grupos && !est.grupos[x.grupo_id]) throw new Error("Grupo de anúncios não encontrado nesta campanha.");
      x.cpc = Number(String(it.cpc).replace(",", "."));
      if (!(x.cpc >= 0.1 && x.cpc <= 100)) throw new Error("CPC inválido.");
      x.descricao = `CPC máximo do grupo “${(est && est.grupos && est.grupos[x.grupo_id]) || x.grupo_id}”: ${brl(x.cpc)}`;
      break;
    case "horario_24h":
      x.descricao = `Horário dos anúncios: ${est && est.nome ? (est.tem_horario ? "programação atual → " : "já está em ") : ""}24 h, todos os dias (remove a programação de horário)`;
      break;
    case "publicar":
      x.grupos = lista(it.grupos, 30);
      x.anuncios_url = lista(it.anuncios_url, 10);
      x.pausar_url = lista(it.pausar_url, 10);
      x.extensoes = !!it.extensoes;
      x.ativar_campanha = !!it.ativar_campanha;
      x.pausar_grupos = lista(it.pausar_grupos, 30);
      x.pausar_campanha = !!it.pausar_campanha;
      if (!x.grupos.length && !x.anuncios_url.length && !x.pausar_url.length && !x.extensoes && !x.ativar_campanha && !x.pausar_grupos.length && !x.pausar_campanha) throw new Error("Nada para publicar.");
      if (x.pausar_campanha) { x.descricao = "Pausar a campanha inteira (fica salva e pode ser reativada quando quiser)"; break; }
      x.descricao = (x.pausar_grupos.length && !x.grupos.length && !x.anuncios_url.length && !x.extensoes && !x.ativar_campanha ? "" : "Publicar: ") + [x.ativar_campanha && "ativar a campanha", x.grupos.length && `ativar os grupos ${x.grupos.map((g) => `“${g}”`).join(", ")}`,
        x.pausar_grupos.length && `pausar ${x.pausar_grupos.length > 1 ? "os grupos" : "o grupo"} ${x.pausar_grupos.map((g) => `“${g}”`).join(", ")}`,
        x.anuncios_url.length && `ativar os anúncios pausados que levam para ${x.anuncios_url.join(", ")}`,
        x.pausar_url.length && `pausar os anúncios que levam para ${x.pausar_url.join(", ")}`,
        x.extensoes && "ativar as extensões pausadas"].filter(Boolean).join("; ");
      break;
  }
  return x;
}

// só para não repetir o que já existe: se o Google recusar a consulta, segue sem ela (o teste do Google continua valendo)
const consultaOpcional = (env, q) => gaql(env, q).catch((err) => { console.error("consulta opcional", err.message); return []; });
async function operacoesExtra(env, campanhaId, it, est) {
  const cid = customerId(env);
  const camp = `customers/${cid}/campaigns/${campanhaId}`;
  const ops = [];
  switch (it.tipo) {
    case "criar_grupo": {
      const ag = `customers/${cid}/adGroups/-1`;
      const g = { resourceName: ag, campaign: camp, name: it.nome, status: "PAUSED", type: "SEARCH_STANDARD" };
      if (it.cpc) g.cpcBidMicros = micros(it.cpc);
      ops.push({ adGroupOperation: { create: g } });
      it.palavras.forEach((p) => ops.push({ adGroupCriterionOperation: { create: { adGroup: ag, status: "ENABLED", keyword: { text: p.texto, matchType: p.correspondencia } } } }));
      it.negativas.forEach((p) => ops.push({ adGroupCriterionOperation: { create: { adGroup: ag, negative: true, keyword: { text: p.texto, matchType: p.correspondencia } } } }));
      ops.push({ adGroupAdOperation: { create: { adGroup: ag, status: "ENABLED", ad: { finalUrls: [it.anuncio.url_final], responsiveSearchAd: rsa(it.anuncio) } } } });
      return ops;
    }
    case "novo_anuncio": {
      const fora = new Set((it.exceto || []).map((n) => n.toLowerCase()));
      const so = new Set((it.grupos || []).map((n) => n.toLowerCase()));
      for (const [gid, nome] of Object.entries(est.grupos)) {
        if (fora.has(String(nome).toLowerCase())) continue;
        if (so.size && !so.has(String(nome).toLowerCase())) continue;
        if (it.se_faltar) {
          const ads = await consultaOpcional(env, `SELECT ad_group.id, ad_group_ad.resource_name, ad_group_ad.status, ad_group_ad.ad.final_urls FROM ad_group_ad WHERE ad_group.id = ${gid} AND ad_group_ad.status = 'ENABLED'`);
          if (ads.some((a) => ((a.adGroupAd.ad || {}).finalUrls || []).map(semBarra).includes(semBarra(it.anuncio.url_final)))) continue;
        }
        ops.push({ adGroupAdOperation: { create: { adGroup: `customers/${cid}/adGroups/${gid}`, status: it.substituir || it.ativo ? "ENABLED" : "PAUSED", ad: { finalUrls: [it.anuncio.url_final], responsiveSearchAd: rsa(it.anuncio) } } } });
        if (it.substituir) {
          const atuais = await gaql(env, `SELECT ad_group_ad.resource_name FROM ad_group_ad WHERE ad_group.id = ${gid} AND ad_group_ad.status = 'ENABLED'`);
          atuais.forEach((a) => ops.push({ adGroupAdOperation: { update: { resourceName: a.adGroupAd.resourceName, status: "PAUSED" }, updateMask: "status" } }));
        }
      }
      return ops;
    }
    case "trocar_anuncios": {
      const gid = (Object.entries(est.grupos).find(([, n]) => String(n).toLowerCase() === it.grupo.toLowerCase()) || [""])[0];
      if (!gid) throw new Error(`Grupo não encontrado: ${it.grupo}`);
      const atuais = await gaql(env, `SELECT ad_group.id, ad_group_ad.resource_name, ad_group_ad.status, ad_group_ad.ad.id, ad_group_ad.ad.responsive_search_ad.headlines FROM ad_group_ad WHERE ad_group.id = ${gid} AND ad_group_ad.status = 'ENABLED'`);
      const chave = (l) => l.map((t) => String(t).toLowerCase()).sort().join("|");
      const novos = new Set(it.anuncios.map((a) => chave(a.titulos)));
      const ficam = new Set();
      // pausa primeiro: o Google aceita no máximo 3 anúncios responsivos ativos por grupo
      atuais.forEach((a) => {
        const k = chave((((a.adGroupAd.ad || {}).responsiveSearchAd || {}).headlines || []).map((h) => h.text));
        if (novos.has(k) && !ficam.has(k)) { ficam.add(k); return; }
        ops.push({ adGroupAdOperation: { update: { resourceName: a.adGroupAd.resourceName, status: "PAUSED" }, updateMask: "status" } });
      });
      it.anuncios.filter((a) => !ficam.has(chave(a.titulos))).forEach((a) => ops.push({ adGroupAdOperation: { create: { adGroup: `customers/${cid}/adGroups/${gid}`, status: "ENABLED", ad: { finalUrls: [a.url_final], responsiveSearchAd: rsa(a) } } } }));
      return ops;
    }
    case "adicionar_locais": {
      const locais = it.locais.every((l) => l && l.id) ? it.locais : await resolverLocais(env, it.locais.map((l) => (l && l.id ? l.id : l)));
      const ja = new Set(est.locais || []);
      locais.filter((l) => !ja.has(String(l.id))).forEach((l) => ops.push({ campaignCriterionOperation: { create: { campaign: camp, location: { geoTargetConstant: `geoTargetConstants/${l.id}` } } } }));
      return ops;
    }
    case "extensoes": {
      let n = 0;
      const liga = (asset, fieldType) => {
        const rn = `customers/${cid}/assets/-${++n}`;
        ops.push({ assetOperation: { create: { resourceName: rn, ...asset } } });
        ops.push({ campaignAssetOperation: { create: { campaign: camp, asset: rn, fieldType, status: "PAUSED" } } });
      };
      it.sitelinks.forEach((s) => liga({ finalUrls: [s.url], sitelinkAsset: Object.assign({ linkText: s.texto }, s.d1 ? { description1: s.d1, description2: s.d2 } : {}) }, "SITELINK"));
      it.destaques.forEach((t) => liga({ calloutAsset: { calloutText: t } }, "CALLOUT"));
      if (it.snippet) liga({ structuredSnippetAsset: { header: it.snippet.cabecalho, values: it.snippet.valores } }, "STRUCTURED_SNIPPET");
      if (it.telefone) liga({ callAsset: { countryCode: "BR", phoneNumber: it.telefone } }, "CALL");
      return ops;
    }
    case "sitelinks_grupo": {
      const gid = (Object.entries(est.grupos).find(([, n]) => String(n).toLowerCase() === it.grupo.toLowerCase()) || [""])[0];
      const ja = await consultaOpcional(env, `SELECT ad_group.id, ad_group_asset.resource_name, ad_group_asset.field_type, ad_group_asset.status, asset.id, asset.sitelink_asset.link_text FROM ad_group_asset WHERE ad_group.id = ${gid} AND ad_group_asset.field_type = SITELINK AND ad_group_asset.status IN (ENABLED, PAUSED)`);
      const textos = new Set(ja.map((a) => String(((a.asset || {}).sitelinkAsset || {}).linkText || "").toLowerCase()));
      it.sitelinks.filter((s) => !textos.has(s.texto.toLowerCase())).forEach((s, n) => {
        const rn = `customers/${cid}/assets/-${n + 1}`;
        ops.push({ assetOperation: { create: { resourceName: rn, finalUrls: [s.url], sitelinkAsset: Object.assign({ linkText: s.texto }, s.d1 ? { description1: s.d1, description2: s.d2 } : {}) } } });
        ops.push({ adGroupAssetOperation: { create: { adGroup: `customers/${cid}/adGroups/${gid}`, asset: rn, fieldType: "SITELINK", status: "ENABLED" } } });
      });
      return ops;
    }
    case "sufixo_url":
      if ((est.sufixo || "") === it.sufixo) return [];
      return [{ campaignOperation: { update: { resourceName: camp, finalUrlSuffix: it.sufixo }, updateMask: "final_url_suffix" } }];
    case "presenca_interesse":
      if (est.geo === "PRESENCE_OR_INTEREST") return [];
      return [{ campaignOperation: { update: { resourceName: camp, geoTargetTypeSetting: { positiveGeoTargetType: "PRESENCE_OR_INTEREST" } }, updateMask: "geo_target_type_setting.positive_geo_target_type" } }];
    case "publicos_observacao": {
      const ja = new Set();
      try {
        const cc = await gaql(env, `SELECT campaign_criterion.user_interest.user_interest_category, campaign_criterion.user_list.user_list, campaign_criterion.custom_audience.custom_audience FROM campaign_criterion WHERE campaign.id = ${campanhaId} AND campaign_criterion.type IN ('USER_INTEREST', 'USER_LIST', 'CUSTOM_AUDIENCE') AND campaign_criterion.status != 'REMOVED'`);
        cc.forEach((c) => { const x = c.campaignCriterion || {}; [x.userInterest && x.userInterest.userInterestCategory, x.userList && x.userList.userList, x.customAudience && x.customAudience.customAudience].filter(Boolean).forEach((rn) => ja.add(String(rn).split("/").pop())); });
      } catch (err) { console.error("publicos existentes", err.message); }
      const melhor = (rows, campo) => rows.map((x) => x[campo]).filter(Boolean).sort((a, b) => String(a.name).length - String(b.name).length)[0];
      const achados = [], faltando = [];
      // catálogo de segmentos do Google (afinidade e no mercado), comparado sem diferenciar maiúsculas:
      // nome exato primeiro, depois os liberados para todos os países, depois o nome mais curto
      let catalogo = [];
      if (it.segmentos.length) {
        catalogo = (await gaql(env, `SELECT user_interest.user_interest_id, user_interest.name, user_interest.taxonomy_type, user_interest.launched_to_all FROM user_interest WHERE user_interest.taxonomy_type IN ('AFFINITY', 'IN_MARKET')`))
          .map((x) => x.userInterest).filter((x) => x && x.name);
      }
      const norm = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
      for (const g of it.segmentos) {
        const b = norm(g.busca);
        const cand = catalogo.filter((x) => x.taxonomyType === g.tipo && norm(x.name).includes(b));
        const u = cand.sort((a, c) => (norm(c.name) === b) - (norm(a.name) === b) || (c.launchedToAll === true) - (a.launchedToAll === true) || String(a.name).length - String(c.name).length)[0];
        if (!u) { faltando.push(g.nome); continue; }
        const idU = String(u.userInterestId || String(u.resourceName || "").split("/").pop());
        if (ja.has(idU)) continue;
        ja.add(idU); achados.push(u.name);
        ops.push({ campaignCriterionOperation: { create: { campaign: camp, userInterest: { userInterestCategory: `customers/${cid}/userInterests/${idU}` } } } });
      }
      for (const g of it.listas) {
        const rows = await gaql(env, `SELECT user_list.id, user_list.name FROM user_list WHERE user_list.name LIKE '%${g.busca}%' AND user_list.membership_status = 'OPEN'`);
        const u = melhor(rows, "userList");
        if (!u) { faltando.push(g.nome); continue; }
        if (ja.has(String(u.id))) continue;
        ja.add(String(u.id)); achados.push(u.name);
        ops.push({ campaignCriterionOperation: { create: { campaign: camp, userList: { userList: `customers/${cid}/userLists/${u.id}` } } } });
      }
      for (const g of it.personalizados) {
        const rows = await gaql(env, `SELECT custom_audience.id, custom_audience.name FROM custom_audience WHERE custom_audience.name LIKE '%${g.busca}%' AND custom_audience.status = 'ENABLED'`);
        const u = melhor(rows, "customAudience");
        if (!u) { faltando.push(g.nome); continue; }
        if (ja.has(String(u.id))) continue;
        ja.add(String(u.id)); achados.push(u.name);
        ops.push({ campaignCriterionOperation: { create: { campaign: camp, customAudience: { customAudience: `customers/${cid}/customAudiences/${u.id}` } } } });
      }
      if (!ops.length && faltando.length) throw new Error(`Nenhum público encontrado no Google: ${faltando.join(", ")}`);
      // o Google recusa o pacote inteiro se um único público não puder entrar nesta campanha
      // (ex.: lista sem permissão para a Rede de Pesquisa); testa um por um e pula só o recusado
      const aceitos = [], adicionados = [], recusados = [];
      for (let i = 0; i < ops.length; i++) {
        try { await mutateGeral(env, [ops[i]], true); aceitos.push(ops[i]); adicionados.push(achados[i]); }
        catch (err) { recusados.push(`${achados[i]} (${String(err.message).replace(/^Request contains an invalid argument\.\s*·?\s*/, "").slice(0, 120)})`); }
      }
      if (!aceitos.length) throw new Error(`O Google recusou todos os públicos nesta campanha: ${recusados.join("; ")}`);
      // modo observação (só ajusta lance, não restringe); em Pesquisa já é o padrão, então se o Google recusar a troca segue sem ela
      const obs = { campaignOperation: { update: { resourceName: camp, targetingSetting: { targetRestrictions: [{ targetingDimension: "AUDIENCE", bidOnly: true }] } }, updateMask: "targeting_setting.target_restrictions" } };
      try { await mutateGeral(env, [obs], true); aceitos.unshift(obs); } catch (err) { console.error("publicos observacao setting", err.message); }
      it.encontrados = adicionados; it.nao_encontrados = faltando; it.recusados = recusados;
      return aceitos;
    }
    case "idiomas": {
      const atuais = await gaql(env, `SELECT campaign_criterion.language.language_constant FROM campaign_criterion WHERE campaign.id = ${campanhaId} AND campaign_criterion.type = 'LANGUAGE' AND campaign_criterion.status != 'REMOVED'`);
      const ja = new Set(atuais.map((c) => String(((c.campaignCriterion || {}).language || {}).languageConstant || "").split("/").pop()));
      // sem nenhum idioma cadastrado a campanha já vale para todos; nesse caso inclui o português para não restringir sem querer
      const codigos = ja.size ? it.codigos : ["pt", ...it.codigos.filter((c) => c !== "pt")];
      codigos.map((c) => IDIOMAS[c][0]).filter((idL) => !ja.has(idL))
        .forEach((idL) => ops.push({ campaignCriterionOperation: { create: { campaign: camp, language: { languageConstant: `languageConstants/${idL}` } } } }));
      return ops;
    }
    case "conversoes_principal": {
      const acoes = await gaql(env, `SELECT conversion_action.resource_name, conversion_action.name, conversion_action.type, conversion_action.primary_for_goal, conversion_action.counting_type, conversion_action.tag_snippets FROM conversion_action WHERE conversion_action.status = 'ENABLED'`);
      // diagnóstico: quantas conversões cada ação marcou nesta campanha, dia a dia (14 dias), e o rótulo de cada tag do site
      let diag = "";
      try {
        const rs = await gaql(env, `SELECT segments.conversion_action_name, segments.date, metrics.conversions, metrics.all_conversions FROM campaign WHERE campaign.id = ${campanhaId} AND segments.date DURING LAST_14_DAYS AND metrics.all_conversions > 0`);
        const por = {};
        for (const r of rs) {
          const n = (r.segments || {}).conversionActionName || "?", d = String((r.segments || {}).date || "").slice(5).split("-").reverse().join("/");
          const c = Number((r.metrics || {}).conversions || 0), t = Number((r.metrics || {}).allConversions || 0);
          (por[n] = por[n] || { c: 0, t: 0, dias: [] });
          por[n].c += c; por[n].t += t; por[n].dias.push(`${d}: ${+t.toFixed(2)}`);
        }
        const linhas = Object.entries(por).sort((a, b) => b[1].t - a[1].t)
          .map(([n, v]) => `${n}: ${+v.c.toFixed(2)} na coluna Conversões, ${+v.t.toFixed(2)} no total (${v.dias.sort().join(", ")})`);
        let rotSwell = "";
        try {
          const cfg = String(env.id_google_ads || env.GOOGLE_ADS_LABEL || "").trim();
          rotSwell = cfg.split("/").pop();
        } catch (e) {}
        const rot = acoes.map((a) => a.conversionAction || {}).filter((c) => c.type === "WEBPAGE").map((c) => {
          const snip = JSON.stringify(c.tagSnippets || []), m = snip.match(/AW-\d+\/([A-Za-z0-9_-]+)/);
          return `${c.name}: rótulo ${m ? m[1] : "?"}${rotSwell && m && m[1] === rotSwell ? " (← É A TAG DO SITE)" : ""}, conta ${c.countingType === "ONE_PER_CLICK" ? "uma por clique" : "todas"}`;
        });
        diag = (rotSwell ? ` ‖ Rótulo usado pelo site: ${rotSwell}` : "") + ` ‖ CONVERSÕES DESTA CAMPANHA NOS ÚLTIMOS 14 DIAS, POR AÇÃO: ${linhas.join("; ") || "nenhuma"} ‖ TAGS DO SITE: ${rot.join("; ")}`;
      } catch (e) { diag = ` ‖ (não consegui ler as conversões por ação: ${e.message})`; }
      it.diagnostico = diag;
      const pref = it.prefixo.toLowerCase(), princ = new Set(it.principais.map((n) => n.toLowerCase()));
      const estado = [], mudou = [];
      for (const a of acoes) {
        const c = a.conversionAction || {}, nome = String(c.name || ""), agora = c.primaryForGoal === true;
        let quer = agora;
        if (nome.toLowerCase().startsWith(pref)) quer = false;
        if (princ.has(nome.toLowerCase())) quer = true;
        if (quer !== agora) {
          ops.push({ conversionActionOperation: { update: { resourceName: c.resourceName, primaryForGoal: quer }, updateMask: "primary_for_goal" } });
          mudou.push(`${nome}: ${agora ? "principal" : "secundária"} → ${quer ? "principal" : "secundária"}`);
        }
        estado.push(`${nome} (${quer ? "PRINCIPAL" : "secundária"})`);
      }
      it.encontrados = mudou; it.estado = estado;
      if (!ops.length) throw new Error(`Nada a mudar, já está assim. Ações de conversão da conta: ${estado.join("; ")}${diag}`);
      return ops;
    }
    case "parcela_impressoes":
      return [{ campaignOperation: { update: { resourceName: camp, targetImpressionShare: { location: "ABSOLUTE_TOP_OF_PAGE", locationFractionMicros: String(Math.round(it.topo_pct * 10000)), cpcBidCeilingMicros: micros(it.cpc_teto) } }, updateMask: "target_impression_share.location,target_impression_share.location_fraction_micros,target_impression_share.cpc_bid_ceiling_micros" } }];
    case "horario_24h": {
      const sch = await gaql(env, `SELECT campaign_criterion.resource_name FROM campaign_criterion WHERE campaign.id = ${campanhaId} AND campaign_criterion.type = 'AD_SCHEDULE' AND campaign_criterion.status != 'REMOVED'`);
      sch.forEach((c) => ops.push({ campaignCriterionOperation: { remove: c.campaignCriterion.resourceName } }));
      return ops;
    }
    case "regiao_raio": {
      const atuais = await gaql(env, `SELECT campaign_criterion.resource_name FROM campaign_criterion WHERE campaign.id = ${campanhaId} AND campaign_criterion.type IN ('LOCATION', 'PROXIMITY') AND campaign_criterion.negative = FALSE AND campaign_criterion.status != 'REMOVED'`);
      ops.push({ campaignCriterionOperation: { create: { campaign: camp, proximity: { geoPoint: { latitudeInMicroDegrees: Math.round(it.lat * 1e6), longitudeInMicroDegrees: Math.round(it.lng * 1e6) }, radius: it.raio_km, radiusUnits: "KILOMETERS" } } } });
      atuais.forEach((c) => ops.push({ campaignCriterionOperation: { remove: c.campaignCriterion.resourceName } }));
      return ops;
    }
    case "trocar_horario": {
      const sch = await gaql(env, `SELECT campaign_criterion.resource_name FROM campaign_criterion WHERE campaign.id = ${campanhaId} AND campaign_criterion.type = 'AD_SCHEDULE' AND campaign_criterion.status != 'REMOVED'`);
      sch.forEach((c) => ops.push({ campaignCriterionOperation: { remove: c.campaignCriterion.resourceName } }));
      it.dias.forEach((d) => ops.push({ campaignCriterionOperation: { create: { campaign: camp, adSchedule: { dayOfWeek: d, startHour: it.inicio, startMinute: "ZERO", endHour: it.fim, endMinute: "ZERO" } } } }));
      return ops;
    }
    case "cpc_grupo":
      return [{ adGroupOperation: { update: { resourceName: `customers/${cid}/adGroups/${it.grupo_id}`, cpcBidMicros: micros(it.cpc) }, updateMask: "cpc_bid_micros" } }];
    case "lance_cliques":
      return [{ campaignOperation: { update: { resourceName: camp, targetSpend: { cpcBidCeilingMicros: micros(it.cpc_max) } }, updateMask: "target_spend.cpc_bid_ceiling_micros" } }];
    case "publicar": {
      if (it.pausar_campanha) return [{ campaignOperation: { update: { resourceName: camp, status: "PAUSED" }, updateMask: "status" } }];
      if (it.ativar_campanha) ops.push({ campaignOperation: { update: { resourceName: camp, status: "ENABLED" }, updateMask: "status" } });
      if ((it.pausar_grupos || []).length) {
        const pausar = new Set(it.pausar_grupos.map((g) => g.toLowerCase()));
        const ga = await gaql(env, `SELECT ad_group.resource_name, ad_group.name FROM ad_group WHERE campaign.id = ${campanhaId} AND ad_group.status = 'ENABLED'`);
        ga.filter((g) => pausar.has(String(g.adGroup.name).toLowerCase()))
          .forEach((g) => ops.push({ adGroupOperation: { update: { resourceName: g.adGroup.resourceName, status: "PAUSED" }, updateMask: "status" } }));
      }
      if (it.grupos.length) {
        const quer = new Set(it.grupos.map((g) => g.toLowerCase()));
        const gs = await gaql(env, `SELECT ad_group.resource_name, ad_group.name, ad_group.status FROM ad_group WHERE campaign.id = ${campanhaId} AND ad_group.status = 'PAUSED'`);
        gs.filter((g) => quer.has(String(g.adGroup.name).toLowerCase()))
          .forEach((g) => ops.push({ adGroupOperation: { update: { resourceName: g.adGroup.resourceName, status: "ENABLED" }, updateMask: "status" } }));
      }
      if (it.anuncios_url.length || it.pausar_url.length) {
        const ativar = new Set(it.anuncios_url.map(semBarra)), pausar = new Set(it.pausar_url.map(semBarra));
        const ads = await gaql(env, `SELECT ad_group_ad.resource_name, ad_group_ad.status, ad_group_ad.ad.final_urls FROM ad_group_ad WHERE campaign.id = ${campanhaId} AND ad_group_ad.status != 'REMOVED' AND ad_group.status != 'REMOVED'`);
        ads.forEach((a) => {
          const urls = ((a.adGroupAd.ad || {}).finalUrls || []).map(semBarra);
          const st = a.adGroupAd.status;
          if (st === "PAUSED" && urls.some((u) => ativar.has(u))) ops.push({ adGroupAdOperation: { update: { resourceName: a.adGroupAd.resourceName, status: "ENABLED" }, updateMask: "status" } });
          else if (st === "ENABLED" && urls.some((u) => pausar.has(u))) ops.push({ adGroupAdOperation: { update: { resourceName: a.adGroupAd.resourceName, status: "PAUSED" }, updateMask: "status" } });
        });
      }
      if (it.extensoes) {
        const cas = await gaql(env, `SELECT campaign_asset.resource_name FROM campaign_asset WHERE campaign.id = ${campanhaId} AND campaign_asset.status = 'PAUSED'`);
        cas.forEach((c) => ops.push({ campaignAssetOperation: { update: { resourceName: c.campaignAsset.resourceName, status: "ENABLED" }, updateMask: "status" } }));
      }
      return ops;
    }
  }
  throw new Error("Tipo desconhecido.");
}

/* ---------- API (sugestões guardadas no KV, chave "gsug:<id>") ---------- */
const PFX = "gsug:";
const chaveSug = (id) => PFX + String(id).padStart(String(id).length > 8 ? 13 : 8, "0");
async function lerSug(env, id) { return env.LEADS.get(chaveSug(id), "json"); }
async function gravarSug(env, s) { await env.LEADS.put(chaveSug(s.id), JSON.stringify(s)); }

// Sugestões que vêm junto com o código: na primeira abertura viram pendentes no CRM e já passam
// pelo teste do Google (validateOnly). Nada é alterado no Google Ads sem o clique em Aplicar.
async function cadastrarProntas(env) {
  for (const p of PRONTAS) {
    const ja = await lerSug(env, p.id);
    if (ja && (ja.status !== "pendente" || ja.testada_em)) continue; // pendente sem teste aprovado: testa de novo
    if (!ja) {
      const nome = p.campanha.replace(/[\\']/g, "\\$&");
      const [c] = await gaql(env, `SELECT campaign.id FROM campaign WHERE campaign.name = '${nome}' AND campaign.status != 'REMOVED'`);
      if (!c) throw new Error(`Campanha “${p.campanha}” não encontrada na conta.`);
      await criarSugestao(env, { ...p, campanha_id: String(c.campaign.id) }, p.id);
      // a nova junta o que estava nas antigas: as que ainda estavam pendentes saem da fila
      for (const velha of p.substitui || []) {
        const s = await lerSug(env, velha);
        if (!s || s.status !== "pendente") continue;
        await gravarSug(env, { ...s, status: "recusada", resultado: null, aplicada_em: new Date().toISOString(), motivo: `Substituída pela sugestão “${p.titulo}”. Nada desta foi aplicado.` });
      }
    }
    // se o Google recusar algum item, o motivo fica guardado na própria sugestão
    try {
      await aplicarSugestao(env, p.id, null, { soTeste: true });
      const s = await lerSug(env, p.id);
      if (s && s.status === "pendente") { s.testada_em = new Date().toISOString(); await gravarSug(env, s); }
    } catch (err) { console.error("teste da sugestão pronta", err.message); }
  }
}

export async function listarSugestoes(env) {
  let aviso;
  try { await cadastrarProntas(env); } catch (err) { aviso = "Não consegui cadastrar a sugestão nova: " + err.message; }
  const out = [];
  let cursor;
  do {
    const r = await env.LEADS.list({ prefix: PFX, cursor });
    for (const k of r.keys) { const s = await env.LEADS.get(k.name, "json"); if (s) out.push(s); }
    cursor = r.list_complete ? null : r.cursor;
  } while (cursor && out.length < 300);
  out.sort((a, b) => ((b.status === "pendente") - (a.status === "pendente")) || b.id - a.id);
  return { ok: true, sugestoes: out.slice(0, 100), ...(aviso ? { aviso } : {}) };
}

export async function criarSugestao(env, b, idFixo) {
  if (!Array.isArray(b.itens) || !b.itens.length || b.itens.length > 20) throw new Error("Informe de 1 a 20 itens.");
  const criacoes = b.itens.filter((it) => it && it.tipo === "criar_campanha").length;
  if (criacoes && criacoes !== b.itens.length) throw new Error("Uma sugestão de campanha nova não pode misturar outros tipos de mudança.");
  let campanhaId, est, itens;
  if (criacoes) {
    campanhaId = "nova";
    itens = [];
    for (const it of b.itens) itens.push(await normalizarCriacao(env, it));
    est = { nome: itens.map((i) => i.nome).join(" + ") + " (nova)" };
  } else {
    campanhaId = num(b.campanha_id);
    if (!campanhaId) throw new Error("Informe a campanha.");
    est = await estado(env, campanhaId);
    if (!idFixo) itens = b.itens.map((it) => normalizarItem(it, est));
    else {
      // sugestão pronta: um item que não serve fica de fora com aviso, sem derrubar os outros
      if (!est.palavras) throw new Error("não consegui ler as palavras-chave da campanha");
      const fora = [];
      itens = b.itens.flatMap((it) => { try { return [normalizarItem(it, est)]; } catch (err) { fora.push(err.message); return []; } });
      if (!itens.length) throw new Error(fora.join(" · "));
      if (fora.length) b = { ...b, motivo: `${b.motivo || ""}\nFicou de fora: ${fora.join(" · ")}` };
    }
  }
  // id pelo horário (o KV pode demorar a refletir um contador, o que repetiria números)
  const id = idFixo || Date.now();
  const sug = {
    id, created_at: new Date().toISOString(), campanha_id: campanhaId, campanha_nome: est.nome,
    titulo: String(b.titulo || "Sugestões para " + est.nome).slice(0, 160),
    motivo: String(b.motivo || "").slice(0, 4000) || null, itens, status: "pendente", resultado: null, aplicada_em: null
  };
  await gravarSug(env, sug);
  return { ok: true, id, campanha: est.nome, itens: itens.map((i) => i.descricao) };
}

export async function recusarSugestao(env, id) {
  const s = await lerSug(env, id);
  if (s && s.status === "pendente") { s.status = "recusada"; s.aplicada_em = new Date().toISOString(); await gravarSug(env, s); }
  return { ok: true };
}

// aplica os itens escolhidos: primeiro testa tudo (validateOnly); se algo falhar, nada muda
export async function aplicarSugestao(env, id, escolhidos, { soTeste = false } = {}) {
  const row = await lerSug(env, id);
  if (!row) throw new Error("Sugestão não encontrada.");
  if (row.status !== "pendente") throw new Error("Esta sugestão já foi " + row.status + ".");
  const todos = row.itens || [];
  const idx = Array.isArray(escolhidos) && escolhidos.length ? escolhidos.map(Number).filter((i) => Number.isInteger(i) && todos[i]) : todos.map((_, i) => i);
  if (!idx.length) throw new Error("Escolha ao menos um item.");
  let ops;
  if (row.campanha_id === "nova") {
    ops = [];
    for (const i of idx) { const it = await normalizarCriacao(env, todos[i]); ops.push({ i, it, geral: operacoesCriacao(env, it) }); }
  } else {
    const est = await estado(env, row.campanha_id);
    // revalida com o estado de agora (a campanha pode ter mudado desde a sugestão)
    ops = idx.map((i) => {
      const it = normalizarItem(todos[i], est);
      if (TIPOS_EXTRA.includes(it.tipo)) return { i, it, extra: true };
      if (it.tipo === "renda_familiar") {
        const geral = operacoesRenda(env, it, est);
        if (!geral.length) throw new Error(`"${it.descricao}": nada a mudar, a campanha já está assim.`);
        return { i, it, geral };
      }
      const op = operacoes(env, row.campanha_id, it, est);
      // já feito (por exemplo, por outra sugestão): pula este item sem derrubar os outros
      if (!op[1].length && idx.length > 1) return { i, it, pronto: true };
      if (!op[1].length) throw new Error(`"${it.descricao}": nada a mudar, a campanha já está assim.`);
      return { i, it, op };
    });
    for (const o of ops) {
      if (!o.extra) continue;
      o.geral = await operacoesExtra(env, row.campanha_id, o.it, est);
      if (!o.geral.length && idx.length > 1) { o.pronto = true; continue; }
      if (!o.geral.length) throw new Error(`"${o.it.descricao}": nada a mudar, a campanha já está assim.`);
    }
  }
  if (ops.every((o) => o.pronto)) throw new Error("Nada a mudar: a campanha já está assim.");
  const executar = (o, validar) => (o.geral ? mutateGeral(env, o.geral, validar) : mutate(env, o.op[0], o.op[1], validar));
  const falhas = [];
  for (const o of ops) {
    if (o.pronto) continue;
    try { await executar(o, true); }
    catch (err) { falhas.push({ item: o.i, descricao: o.it.descricao, erro: err.message }); }
  }
  if (falhas.length) {
    // guarda o motivo (a sugestão continua pendente) para mostrar na tela e para análise depois
    row.resultado = { teste_falhou: falhas, em: new Date().toISOString() }; await gravarSug(env, row);
    throw new Error(falhas.map((f) => `Teste no Google recusou "${f.descricao}": ${f.erro}`).join(" · ") + ". Nada foi alterado. Desmarque o item recusado e aplique o resto.");
  }
  if (soTeste) {
    if (row.resultado) { row.resultado = null; await gravarSug(env, row); }
    return { ok: true, teste: true, itens: ops.map((o) => o.it.descricao + (o.it.tipo === "conversoes_principal" ? ` → vai mudar: ${(o.it.encontrados || []).join("; ")} · como fica: ${(o.it.estado || []).join("; ")}${o.it.diagnostico || ""}` : "") + ((o.it.recusados || []).length ? ` (o Google não aceita nesta campanha e serão pulados: ${o.it.recusados.join("; ")})` : "")) };
  }
  const resultado = [];
  for (const o of ops) {
    const { i, it } = o;
    if (o.pronto) { resultado.push({ item: i, ok: true, descricao: it.descricao + " (já estava assim)" }); continue; }
    try {
      const d = await executar(o, false);
      const recursos = (d.results || []).map((x) => x.resourceName)
        .concat((d.mutateOperationResponses || []).map((x) => Object.values(x)[0] && Object.values(x)[0].resourceName).filter(Boolean));
      const extraTxt = it.tipo === "conversoes_principal" ? ` → mudou: ${(it.encontrados || []).join("; ")} · como ficou: ${(it.estado || []).join("; ")}${it.diagnostico || ""}` : it.tipo === "publicos_observacao" ? ` → adicionados: ${(it.encontrados || []).join(", ") || "nenhum novo"}${(it.nao_encontrados || []).length ? ` · não encontrados no Google: ${it.nao_encontrados.join(", ")}` : ""}${(it.recusados || []).length ? ` · recusados pelo Google nesta campanha: ${it.recusados.join("; ")}` : ""}` : "";
      resultado.push({ item: i, ok: true, descricao: it.descricao + extraTxt, recursos });
    } catch (err) {
      resultado.push({ item: i, ok: false, descricao: it.descricao, erro: err.message });
    }
  }
  const okTodos = resultado.every((r) => r.ok);
  row.status = okTodos ? "aplicada" : "parcial"; row.resultado = resultado; row.aplicada_em = new Date().toISOString();
  await gravarSug(env, row);
  return { ok: true, status: okTodos ? "aplicada" : "parcial", resultado };
}
