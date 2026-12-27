// Sugestões preparadas fora do CRM. Cada uma é cadastrada uma única vez, como PENDENTE,
// quando alguém abre o CRM (ver cadastrarProntas em sugestoes.js). O id não pode se repetir.
const frase = (lista) => lista.map((texto) => ({ texto, correspondencia: "PHRASE" }));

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
      { tipo: "adicionar_palavras", grupo: "60+", cpc: 8, palavras: frase(["medsenior preço", "medsenior valores", "contratar medsenior",
        "prevent senior preço", "prevent senior valores", "contratar prevent senior"]) },
      { tipo: "negativas_campanha", palavras: frase(["endereço", "telefone", "telefones", "whatsapp medsenior", "whatsapp prevent senior", "boleto", "boletos",
        "emergencia", "emergência", "pronto atendimento", "autorizador", "cardiologista", "oftalmologista", "neurologista", "para corretores", "leve corretor"]) },
      { tipo: "pausar_palavras", palavras: ["plano odontológico empresarial"] }
    ]
  }
];
