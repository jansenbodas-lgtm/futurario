// Sugestões preparadas fora do CRM. Cada uma é cadastrada uma única vez, como PENDENTE,
// quando alguém abre o CRM (ver cadastrarProntas em sugestoes.js). O id não pode se repetir.
const frase = (lista) => lista.map((texto) => ({ texto, correspondencia: "PHRASE" }));

const PRECOS = "https://planosdesaude.futurariocorretora.com.br/precos-60-mais/";
const COMPRA_60 = frase(["medsenior preço", "medsenior valores", "contratar medsenior",
  "prevent senior preço", "prevent senior valores", "contratar prevent senior"]);

export const PRONTAS = [
  {
    id: 1798390800001,
    campanha: "15/11/26 Futura Rio - Pesquisa",
    titulo: "Futura Rio: focar em quem quer contratar plano",
    motivo: "De 15 a 27/12 a campanha teve 40 cliques, R$ 308,32 e nenhuma conversão. A maior parte dos cliques com termo visível veio de buscas por MedSênior e Prevent, " +
      "muitas de quem já é cliente. Ela perdeu cerca de 42% das impressões por classificação (lance e qualidade) e só uns 3% por orçamento, por isso o orçamento não muda.\n" +
      "R$ 15 é um lance de teste, não uma estimativa do Google. Desmarque a pausa do odontológico se ele for um foco seu. Depois de aplicar, espere uns 7 dias antes de mexer de novo.",
    itens: [
      { tipo: "cpc_palavras", cpc: 15, palavras: ["plano de saúde empresarial", "plano de saúde empresarial preço", "cotação plano de saúde empresarial",
        "plano de saúde para empresa", "plano de saúde mei", "quanto custa plano de saúde"] },
      { tipo: "adicionar_palavras", grupo: "60+", cpc: 8, palavras: COMPRA_60 },
      { tipo: "negativas_campanha", palavras: frase(["endereço", "telefone", "telefones", "whatsapp medsenior", "whatsapp prevent senior", "boleto", "boletos",
        "emergencia", "emergência", "pronto atendimento", "autorizador", "cardiologista", "oftalmologista", "neurologista", "para corretores", "leve corretor"]) },
      { tipo: "pausar_palavras", palavras: ["plano odontológico empresarial"] }
    ]
  },
  {
    id: 1798394400001,
    campanha: "15/11/26 Futura Rio - Pesquisa",
    titulo: "Futura Rio: levar MedSênior e Prevent para a página de preços",
    motivo: "Quem procura preço ou quer contratar MedSênior ou Prevent passa a cair na página com a tabela de preços por idade, em vez da página geral 60+. O orçamento não muda.\n" +
      "O anúncio novo mostra o preço de R$ 1.416,08 (MedSênior RJ1, 59 anos ou mais, tabela consultada em 27/12/2026). Se a tabela mudar, troque o anúncio e a página.\n" +
      "Pode ser aplicada antes ou depois da sugestão “focar em quem quer contratar plano”.",
    itens: [
      { tipo: "adicionar_palavras", grupo: "60+", cpc: 8, url: PRECOS, palavras: COMPRA_60 },
      { tipo: "novo_anuncio", ativo: true, grupos: ["60+"], anuncio: {
        url_final: PRECOS, caminho1: "precos", caminho2: "60-mais",
        titulos: ["Preços de Planos 60+ no Rio", "A Partir de R$ 1.416,08/mês", "Tabela de Preços por Idade", "Plano de Saúde 60+ no RJ", "Veja o Preço Antes de Ligar",
          "Enfermaria ou Apartamento", "Compare Hospitais e Preços", "Para Contratar Plano Novo", "Cotação Grátis no WhatsApp", "Corretora 5 Estrelas no Google", "Futura Rio Corretora"],
        descricoes: ["Veja a tabela de preços por idade e compare os planos no Rio. Cotação grátis no WhatsApp.",
          "Plano individual para 59 anos ou mais, a partir de R$ 1.416,08 por mês. Fale com a Carla.",
          "Corretora independente: compare hospitais, tipo de quarto e preço antes de contratar.",
          "Já tem plano? Confiro se dá para aproveitar a carência antes de você trocar."] } }
    ]
  }
];
