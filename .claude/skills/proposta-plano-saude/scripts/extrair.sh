#!/usr/bin/env bash
# Extrai o texto de um PDF do Simulador Online, sem linhas vazias nem rodapés do simulador.
# Uso: bash extrair.sh cotacao.pdf > cotacao.txt
pdftotext -layout "$1" - | grep -v "^\s*$" | grep -v "simuladoronline\|Simulador Online"
