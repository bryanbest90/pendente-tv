#!/usr/bin/env bash
# Reescreve o RETRATO AUTOMATICO do ONDE_PARAMOS.md.
#
# Só a parte mecânica — últimos commits, arquivos de SQL por data, o que
# mudou na semana. O que precisa de cabeça (o que está aberto, o que foi
# decidido) continua escrito à mão, acima do marcador.
#
# Rodar da raiz do repositório:  bash scripts/onde_paramos.sh
set -euo pipefail

cd "$(dirname "$0")/.."
ARQ=ONDE_PARAMOS.md
MARCA='<!-- RETRATO AUTOMATICO - nao edite daqui para baixo, o script reescreve -->'

if ! grep -qF "$MARCA" "$ARQ"; then
  echo "ERRO: não achei o marcador no $ARQ. Nada foi mudado." >&2
  exit 1
fi

# Tudo até o marcador, inclusive, fica como está.
sed -n "1,/$(printf '%s' "$MARCA" | sed 's/[][\.*^$/]/\\&/g')/p" "$ARQ" > "$ARQ.novo"

{
  echo
  echo "_Retrato de $(date '+%d/%m/%Y %H:%M'), escrito por \`scripts/onde_paramos.sh\`._"
  echo
  echo "### Últimos 12 commits"
  echo
  git log --pretty='- `%h` %s — _%ad_' --date=format:'%d/%m' -12
  echo
  echo "### Arquivos de SQL, do mais novo para o mais velho"
  echo
  echo "A data é a do último commit que mexeu no arquivo. Arquivo novo ou"
  echo "mexido e ainda não rodado no Supabase é o que costuma faltar."
  echo
  for f in sql/*.sql; do
    iso=$(git log -1 --date=format:'%Y%m%d' --pretty='%ad' -- "$f")
    br=$(git  log -1 --date=format:'%d/%m/%Y' --pretty='%ad' -- "$f")
    printf '%s\t- `%s` — %s\n' "${iso:-00000000}" "$f" "${br:-nunca commitado}"
  done | sort -rn | cut -f2- | head -15
  echo
  echo "### Mexido nos últimos 7 dias"
  echo
  git log --since='7 days ago' --name-only --pretty=format: \
    | sed '/^$/d' | sort | uniq -c | sort -rn | head -12 \
    | awk '{printf "- `%s` — %s commits\n", $2, $1}'
  echo
} >> "$ARQ.novo"

mv "$ARQ.novo" "$ARQ"
echo "pronto: $ARQ atualizado."
