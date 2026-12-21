---
name: proposta-plano-saude
description: Monta a proposta em PDF que a Carla (Futura Rio Corretora) envia para o cliente, a partir das cotações do Simulador Online (PDF) ou de prints de tabela. Use sempre que ela mandar cotações/PDFs de operadoras e pedir proposta, cotação, comparativo, "documento para o cliente" ou "faz no mesmo formato".
---

# Proposta de plano de saúde (Futura Rio)

A Carla manda 1 ou mais cotações (PDFs do Simulador Online, prints) e algumas linhas sobre o cliente.
Você devolve **um PDF A4 bonito, de 3 a 4 páginas**, escrito de um jeito que **uma criança de 8 anos entenderia**,
que vende com **gatilhos mentais verdadeiros** e destaca **hospitais e laboratórios perto de onde o cliente mora**.

## 1. Entender o pedido

Anote antes de escrever (pergunte só o que não dá para deduzir e for decisivo):

- **Cliente:** nome (grafia exata, ex.: "Maryana com Y"), idade(s), bairro/região, quem decide (mãe, filho, empresa).
- **Situação atual:** plano e valor que paga hoje (se trocar de plano, a economia vira o centro da proposta).
- **Planos a comparar** e o que a Carla disse de cada um: descontos e promoções (com prazo), odonto grátis,
  coparticipação, obstetrícia, acomodação, aproveitamento de carência, benefícios extras.
- **O que ela pediu para enfatizar** (região, pediatria, Rede D'Or, economia, adolescente, 60+...).
- **O que ela pediu para NÃO falar** e se vai **foto + telefone** dela no final.

### Regras fixas da Carla (valem sempre, salvo pedido contrário)

- Linguagem simples, frases curtas, "em palavras simples", exemplos do dia a dia. Trate 60+ por "a senhora/o senhor".
- **Gatilhos mentais só com fatos verdadeiros:** dor (fila da UPA, febre no domingo, pagar caro todo mês),
  desejo (atendida perto de casa, dinheiro sobrando, quarto só seu), urgência e escassez reais (promoção com prazo, preço de tabela muda).
  Nunca invente prazo, vaga, desconto ou cobertura.
- **Carência:** só fale se ela pedir. Se ela disser que o cliente vai aproveitar carência, diga que "a operadora faz aproveitamento de carência" (sem detalhar regras).
- **Coparticipação:** se for parcial (só terapias) e ela não pedir para detalhar, não mencione. Se ela pedir, mostre tabela "quanto paga quando usa" com R$ 0 onde não há cobrança.
- **Obstetrícia:** se o plano não cobre parto, deixe isso MUITO claro (etiqueta "🚫 SEM PARTO" e caixa vermelha `.noob`).
- **Hospital "H" = só internação eletiva** (marcada pelo médico), **não é urgência/emergência**. Sempre marque cada hospital
  com a etiqueta `🚑 PRONTO-SOCORRO` (`.ps`) ou `📅 SÓ INTERNAÇÃO MARCADA` (`.hh`) e explique a legenda (ex.: Vitória na Barra na MedSênior é H).
- **Pediatria:** quando pedido, seção separada só com hospitais pediátricos do **município do Rio**.
- **Região:** destaque os hospitais perto do bairro do cliente numa caixa própria (`.taq` + `.tg`), com ⭐ nos principais; depois "Outros hospitais".
- **Laboratórios** sempre aparecem.
- Seção **"⚠️ Por que decidir agora"** (3 bullets verdadeiros) e **"💡 Em palavras simples"** dizendo qual plano é para qual desejo.
- Fechamento com foto e WhatsApp `(21) 98379-9691` (classe `.cta`, foto `{{FOTO}}`), **a não ser que ela diga para não colocar**.
  Sem foto/telefone: tire também o telefone do cabeçalho e não faça o bloco final.
- Não coloque documentos necessários, entrevista médica nem regras internas da operadora, a não ser que ela peça.
- Rodapé de cada página: "Rede conforme documentos das operadoras emitidos em DD/MM/AAAA. A rede credenciada pode mudar; confirmamos tudo no dia da contratação."

## 2. Extrair os dados

```bash
SK=.claude/skills/proposta-plano-saude
mkdir -p "$SCRATCH/cotX" && cp <pdfs enviados> "$SCRATCH/cotX/"
bash $SK/scripts/extrair.sh "$SCRATCH/cotX/a.pdf" > "$SCRATCH/cotX/a.txt"
```

(`$SCRATCH` = diretório de rascunho da sessão.) Leia o .txt inteiro. Pegue: nome exato do plano, (E)/(A), valor por faixa etária
e total, mês da tabela, taxas, coparticipação, rede (com as siglas H, PS, PA, M, UE, AMB, *NE) e laboratórios.
Atenção: a rede vem em colunas misturadas no texto; confira a que região cada hospital pertence antes de dizer que é "na Barra".
Na dúvida, não afirme o bairro.

## 3. Fazer as contas (sempre em Python)

- Total = soma de cada vida; confira com o total do documento.
- Desconto: valor × (1 − %), arredondado em centavos, e diga em quais parcelas vale.
- Troca de plano: economia/mês = atual − novo; economia/ano = × 12; "1º ano com a promoção" = 12 × atual − soma das 12 parcelas novas.
- Formato brasileiro: `R$ 1.234,56`.
- Se algo que a Carla disse diverge do documento (valor, promoção vencida, cobertura), **faça como ela disse e avise na resposta final**.

## 4. Montar o HTML

Copie o exemplo mais parecido de `exemplos/` para o rascunho e reescreva o conteúdo (não edite os exemplos):

- `exemplos/salete.html`: troca de plano 60+ focada em **economia**, 3 opções, rede por região com etiquetas PS/H.
- `exemplos/maryana.html`: 4 opções em cards 2x2, com/sem parto, coparticipação parcial, presentes (odonto), região.

Marcadores: `{{CSS}}` (estilo), `{{IMG}}` (= `public/img` do site: `logo-futura-rio-2026.png` e
`operadoras/{amil,assim,bradesco,klini,leve,medsenior,porto,prevent,sulamerica}.webp`), `{{FOTO}}` (foto da Carla).
Sem logo da operadora (ex.: Unimed): use o texto `<span class="unlogo">Unimed</span>`.

Estrutura usual (cada página é um `<section class="pg">` com o cabeçalho `.top`):
1. **Capa:** título com o nome do cliente e o desejo principal; caixa de dor `.dor` (ou `.hoje` com o valor atual em vermelho);
   cards dos planos (`.card` + `.three3` para 3, `.g2` para 4, `.two` para 2) com etiqueta de acomodação (`.acc.ap`/`.acc.en`),
   preço `.price`, promoção `.promo`, selo `.win` ("MAIS BARATO", "MAIOR ECONOMIA"); explicação enfermaria × apartamento.
2. **Dinheiro:** tabela `.copa` (economia, promoções, coparticipação) e caixas `.box`.
3. **Rede perto de casa:** `.taq` com `.tg` (um bloco por plano), legenda `.leg`, etiquetas `.ps`/`.hh`, "Outros hospitais".
4. **Fechamento:** laboratórios, "📊 Resumo em 1 minuto" (`.cmp`), "💡 Em palavras simples" (`.honest.big`),
   "⚠️ Por que decidir agora" (`.urg`), `.cta` com foto.

## 5. Gerar e conferir

```bash
node $SK/scripts/render.js "$SCRATCH/cotX/proposta.html" "$SCRATCH/cotX/out/Proposta-Nome.pdf"
```

- Tem que sair `estourou: [false,...]`. Se alguma página estourar, enxugue o texto ou mova um bloco para outra página.
- **Olhe cada `pN.png`** antes de enviar: textos quebrados, caixas vazias, logo faltando, nome do cliente certo, valores certos.
- Envie o PDF com SendUserFile (display "render").

## 6. Resposta final para a Carla

Em português, curta: o que tem em cada página, a tabela de valores/economia e uma lista **"Confira antes de mandar"**
com tudo que você deduziu, o que diverge do documento e o que deixou de fora de propósito.
Se ela pedir, cadastre o cliente no CRM (`/admin/api/leads`) e mude a etapa (ex.: `cotacao_enviada`).
