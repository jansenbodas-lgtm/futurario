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
  },
  {
    id: 1798647000001,
    campanha: "15/11/26 Futura Rio - Pesquisa",
    titulo: "Futura Rio: títulos e descrições novos (Corretora RJ e 60+)",
    motivo: "Troca os anúncios dos dois conjuntos: mais palavras que as pessoas pesquisam, preço à vista no 60+ e o aviso de que é para contratar plano novo, para afastar quem já é cliente e procura a operadora.\n" +
      "Os anúncios atuais são pausados, não apagados. Os novos ainda passam pela revisão do Google. Orçamento, lances e palavras não mudam.\n" +
      "Os dois anúncios do 60+ levam para a página de preços e um deles mostra R$ 1.416,08 (MedSênior RJ1, 59 anos ou mais, tabela consultada em 27/12/2026). Se a tabela mudar, troque o anúncio e a página.",
    itens: [
      { tipo: "trocar_anuncios", grupo: "Corretora RJ", anuncios: [
        { url_final: SITE, caminho1: "cotacao", caminho2: "rj",
          titulos: ["Cotação de Plano de Saúde RJ", "Corretora de Plano de Saúde RJ", "Contratar Plano de Saúde no RJ", "Compare Preço, Rede e Hospital", "9 Operadoras em Uma Cotação",
            "Mesmo Preço da Operadora", "Cotação Grátis no WhatsApp", "Só Nome e WhatsApp", "5 Estrelas no Google", "Mais de 10 Anos no Mercado", "Plano Individual e Familiar",
            "Plano Empresarial e MEI", "Quanto Custa Plano de Saúde?", "Fale Direto com a Carla", "Futura Rio Corretora"],
          descricoes: ["Cotação de plano de saúde no RJ: compare preço, rede e hospitais de 9 operadoras.",
            "Quer contratar plano de saúde? Deixe nome e WhatsApp e receba a comparação. É grátis.",
            "Você paga o mesmo valor da operadora. A consultoria da corretora não tem custo.",
            "Atendimento direto com a corretora Carla Jansen, há mais de 10 anos no Rio de Janeiro."] },
        { url_final: SITE, caminho1: "corretora", caminho2: "rj",
          titulos: ["Corretora de Planos de Saúde", "Corretor de Plano de Saúde RJ", "Plano de Saúde: Preços no RJ", "Qual Plano Cabe no Seu Bolso?", "Seu Hospital Está na Rede?",
            "Já Tem Plano? Veja a Carência", "Peça Sua Cotação Grátis", "Sem Robô e Sem Call Center", "Avaliações 5 Estrelas", "Corretora no Rio de Janeiro", "Para Contratar Plano Novo",
            "Para Você ou Sua Família", "Empresa a Partir de 2 Vidas", "Opções Lado a Lado", "Ajuda do Início ao Fim"],
          descricoes: ["Corretora de planos de saúde no Rio. Comparo as operadoras e envio opções no WhatsApp.",
            "Diga a idade e o bairro. Mostro quais planos têm os hospitais que você usa.",
            "Vai trocar de plano? Confiro se dá para aproveitar a carência antes de você contratar.",
            "Preço, rede, carência e reajuste explicados antes de você assinar. Cotação grátis."] }
      ] },
      { tipo: "trocar_anuncios", grupo: "60+", anuncios: [
        { url_final: PRECOS, caminho1: "precos", caminho2: "60-mais",
          titulos: ["Plano de Saúde Idoso: Preços", "A Partir de R$ 1.416,08/mês", "Plano de Saúde 60+ no RJ", "Tabela de Preços por Idade", "Quanto Custa Plano para Idoso?",
            "Enfermaria ou Apartamento", "Compare Hospitais e Preços", "Para Contratar Plano Novo", "Veja o Preço Antes de Ligar", "Cotação Grátis no WhatsApp", "Plano de Saúde Sênior no RJ",
            "Valores para 59 Anos ou Mais", "Corretora 5 Estrelas no Google", "Fale Direto com a Carla", "Futura Rio Corretora"],
          descricoes: ["Veja quanto custa um plano de saúde para idosos no Rio, com a tabela de preços por idade.",
            "Plano individual para 59 anos ou mais, a partir de R$ 1.416,08 por mês. Compare opções.",
            "Contrate plano de saúde sênior com ajuda: comparo hospitais, tipo de quarto e preço.",
            "Já tem plano? Confiro se dá para aproveitar a carência antes de você trocar."] },
        { url_final: PRECOS, caminho1: "idosos", caminho2: "cotacao",
          titulos: ["Plano de Saúde para Idosos RJ", "Plano de Saúde Terceira Idade", "Contratar Plano para Idoso", "Cotação Plano de Saúde Idoso", "Plano de Saúde para Seus Pais",
            "Opções Também Depois dos 70", "Quais Hospitais Atendem?", "Compare Antes de Contratar", "Explicação Sem Pressa", "Só Nome e WhatsApp", "Atendimento Sem Robô",
            "Mais de 10 Anos no Mercado", "5 Estrelas no Google", "Corretora no Rio de Janeiro", "Peça Sua Cotação Grátis"],
          descricoes: ["Plano de saúde para idosos no RJ: compare preços e hospitais e peça a cotação grátis.",
            "Cuida dos seus pais? Explico tudo com calma e envio as opções por escrito no WhatsApp.",
            "Depois dos 59 não há reajuste por faixa etária (regra ANS), só o anual. Planeje com calma.",
            "Você paga o valor da operadora. A ajuda da corretora Carla Jansen não tem custo."] }
      ] }
    ]
  }
];
