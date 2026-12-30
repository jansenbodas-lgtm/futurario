// Sugestões preparadas fora do CRM. Cada uma é cadastrada uma única vez, como PENDENTE,
// quando alguém abre o CRM (ver cadastrarProntas em sugestoes.js). O id não pode se repetir.
// Ids já usados: 1798390800001, 1798394400001 (juntadas na de baixo).
const frase = (lista) => lista.map((texto) => ({ texto, correspondencia: "PHRASE" }));
const SITE = "https://planosdesaude.futurariocorretora.com.br/";
const PRECOS = SITE + "precos-60-mais/";

export const PRONTAS = [
  {
    id: 1798397000001,
    substitui: [1798390800001, 1798394400001],
    campanha: "15/11/26 Futura Rio - Pesquisa",
    titulo: "Futura Rio: foco em Corretora e 60+, só alta intenção",
    motivo: "Pausa o Empresarial, deixa no Corretora RJ e no 60+ só as palavras de quem quer contratar e sobe os lances. Substitui as duas sugestões anteriores. O orçamento não muda.\n" +
      "R$ 15 é um lance de teste, não uma estimativa do Google. Com R$ 50 por dia, dá uns 3 a 5 cliques por dia. Tudo pode ser desfeito: nada é apagado, só pausado.\n" +
      "O anúncio novo mostra R$ 1.416,08 (MedSênior RJ1, 59 anos ou mais, tabela consultada em 27/12/2026). Se a tabela mudar, troque o anúncio e a página. Depois de aplicar, espere uns 7 dias antes de mexer de novo.",
    itens: [
      { tipo: "publicar", pausar_grupos: ["Empresarial / MEI"] },
      { tipo: "adicionar_palavras", grupo: "60+", cpc: 10, url: PRECOS, palavras: frase(["medsenior preço", "medsenior valores", "contratar medsenior",
        "prevent senior preço", "prevent senior valores", "contratar prevent senior"]) },
      { tipo: "adicionar_palavras", grupo: "60+", cpc: 15, url: PRECOS, palavras: frase(["contratar plano de saúde para idoso", "quanto custa plano de saúde para idoso", "plano de saúde idoso valor",
        "plano de saúde para idosos preço", "plano de saúde para idosos valores", "cotação plano de saúde idoso"]) },
      { tipo: "cpc_palavras", cpc: 15, palavras: ["plano de saúde para idosos", "plano de saúde para idoso", "plano de saúde terceira idade", "plano de saúde para idosos rj",
        "plano de saúde sênior rj", "plano de saúde idoso rio de janeiro"] },
      { tipo: "cpc_palavras", cpc: 15, palavras: ["corretora de planos de saúde", "corretora de plano de saúde", "corretora de plano de saúde rj", "corretora de plano de saúde rio de janeiro",
        "corretor de plano de saúde rj", "corretor de plano de saúde perto de mim", "corretora plano de saúde perto de mim", "contratar plano de saúde", "cotação plano de saúde",
        "cotação de plano de saúde", "quanto custa plano de saúde", "plano de saúde preço rj", "plano de saúde valores rj"] },
      { tipo: "pausar_palavras", palavras: ["plano de saúde rj", "plano de saúde rio de janeiro", "plano de saúde individual rj", "plano de saúde familiar rj", "plano de saúde para família rj",
        "plano de saúde sênior", "plano de saúde melhor idade", "plano de saúde para aposentados", "plano de saúde 60 anos"] },
      { tipo: "novo_anuncio", ativo: true, se_faltar: true, grupos: ["60+"], anuncio: {
        url_final: PRECOS, caminho1: "precos", caminho2: "60-mais",
        titulos: ["Preços de Planos 60+ no Rio", "A Partir de R$ 1.416,08/mês", "Tabela de Preços por Idade", "Plano de Saúde 60+ no RJ", "Veja o Preço Antes de Ligar",
          "Enfermaria ou Apartamento", "Compare Hospitais e Preços", "Para Contratar Plano Novo", "Cotação Grátis no WhatsApp", "Corretora 5 Estrelas no Google", "Futura Rio Corretora"],
        descricoes: ["Veja a tabela de preços por idade e compare os planos no Rio. Cotação grátis no WhatsApp.",
          "Plano individual para 59 anos ou mais, a partir de R$ 1.416,08 por mês. Fale com a Carla.",
          "Corretora independente: compare hospitais, tipo de quarto e preço antes de contratar.",
          "Já tem plano? Confiro se dá para aproveitar a carência antes de você trocar."] } },
      { tipo: "negativas_campanha", palavras: frase(["endereço", "telefone", "telefones", "whatsapp medsenior", "whatsapp prevent senior", "boleto", "boletos",
        "emergencia", "emergência", "pronto atendimento", "autorizador", "cardiologista", "oftalmologista", "neurologista", "para corretores", "leve corretor"]) }
    ]
  },
  {
    id: 1798640000001,
    campanha: "15/11/26 Futura Rio - Pesquisa",
    titulo: "Futura Rio: 5 sitelinks em cada conjunto (Corretora RJ e 60+)",
    motivo: "Links extras embaixo do anúncio, cada um para uma parte do site. O orçamento e os lances não mudam.\n" +
      "Os sitelinks do conjunto passam a valer no lugar dos sitelinks gerais da campanha, se houver. O Google escolhe quais mostrar em cada busca e ainda revisa cada um depois de criado.",
    itens: [
      { tipo: "sitelinks_grupo", grupo: "Corretora RJ", sitelinks: [
        { texto: "Cotação Grátis", d1: "Só nome e WhatsApp", d2: "Você fala direto com a Carla", url: SITE + "#cotacao" },
        { texto: "Compare 9 Operadoras", d1: "Preço, rede e hospitais", d2: "Opções lado a lado no Rio", url: SITE + "#operadoras" },
        { texto: "Individual e Familiar", d1: "Para você, cônjuge, filhos e pais", d2: "Rede perto da sua casa", url: SITE + "#planos" },
        { texto: "Planos para 60+", d1: "Opções também depois dos 70", d2: "Reajuste mais previsível", url: SITE + "60-mais/" },
        { texto: "Avaliações de Clientes", d1: "5 estrelas no Google", d2: "Mais de 10 anos no mercado", url: SITE + "#depoimentos" }
      ] },
      { tipo: "sitelinks_grupo", grupo: "60+", sitelinks: [
        { texto: "Tabela de Preços 60+", d1: "Valores por idade e por plano", d2: "Enfermaria ou apartamento", url: PRECOS },
        { texto: "Hospitais de Cada Plano", d1: "Pronto-socorro ou só internação", d2: "Confira o hospital que você usa", url: PRECOS + "#t-rede" },
        { texto: "Dúvidas sobre Preços", d1: "O preço muda aos 70 ou 80 anos?", d2: "Veja antes de contratar", url: PRECOS + "#t-faq" },
        { texto: "Cotação 60+ Grátis", d1: "Só nome e WhatsApp", d2: "Você fala direto com a Carla", url: SITE + "60-mais/#cotacao" },
        { texto: "Conheça a Corretora", d1: "Carla Jansen, há mais de 10 anos", d2: "Atendimento pessoal, sem robô", url: SITE + "#sobre" }
      ] }
    ]
  }
];
