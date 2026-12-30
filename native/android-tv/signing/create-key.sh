#!/usr/bin/env bash
# Creates the fixed signing key of the TV app and stores it as the two secrets of the environment tv-release (TV-5).
# Meant for a Codespace of this repository: see ../README.md. Nothing secret is printed or passed as an argument.
set -euo pipefail
set +x

repo=${GITHUB_REPOSITORY:-felipeteixeirams/music-player}
environment=tv-release
# Ignored by git (../.gitignore): it stays in this machine for the backup
file=$(cd "$(dirname "$0")/.." && pwd)/aurastream-tv.p12

stop() { echo "PARADO: $*" >&2; exit 1; }

# The environment is what keeps other branches away from the key: refuse to store it anywhere less strict
api="https://api.github.com/repos/$repo/environments/$environment"
restrict="Abra Settings > Environments > $environment (crie só se não aparecer na lista) e deixe só o branch main (README, passo 1)."
# Only a 404 means "not there": a network failure or the API limit must not send the user to create anything
query() { # url, message for a 404
  local answer status
  answer=$(curl -sS -w '\n%{http_code}' "$1") || stop "não foi possível consultar o GitHub (falha de rede). Nada foi gravado: tente de novo em alguns minutos."
  status=${answer##*$'\n'}
  case $status in
    200) printf '%s' "${answer%$'\n'*}";;
    404) stop "$2";;
    *) stop "o GitHub não respondeu à consulta (HTTP $status; pode ser o limite de consultas). Nada foi gravado: tente de novo em alguns minutos.";;
  esac
}
settings=$(query "$api" "o environment $environment não existe. $restrict") || exit 1
policies=$(query "$api/deployment-branch-policies" "o environment $environment não está restrito a branches escolhidos. $restrict") || exit 1
python3 -I -c '
import json, sys
rule = json.loads(sys.argv[1]).get("deployment_branch_policy") or {}
branches = [(p["name"], p.get("type", "branch")) for p in json.loads(sys.argv[2])["branch_policies"]]
sys.exit(0 if rule.get("custom_branch_policies") and branches == [("main", "branch")] else 1)
' "$settings" "$policies" || stop "o environment $environment precisa aceitar só o branch main. $restrict"

# Ask again instead of leaving: what is pasted after the script ends goes to the shell, and into its history
while :; do
  read -r -s -p 'Senha da chave (cole e aperte Enter; não aparece): ' TV_PASS || stop "sem senha."; echo
  [ "${#TV_PASS}" -ge 12 ] && break
  echo "A senha precisa de pelo menos 12 caracteres. Cole de novo."
done
while :; do
  read -r -s -p 'Token do GitHub (cole e aperte Enter; não aparece): ' token || stop "sem token."; echo
  [ -n "$token" ] && break
  echo "Não veio nenhum token. Cole de novo."
done
export TV_PASS

# Writing over a stored key changes the signature of the app: only with an explicit confirmation
stored=$(GH_TOKEN="$token" gh secret list --env "$environment" --repo "$repo") \
  || stop "não foi possível consultar os segredos: confira o token (README, passo 3) e a rede. Nada foi gravado."
if grep -q '^ANDROID_TV_KEYSTORE' <<< "$stored"; then
  echo "ATENÇÃO: já há segredo da chave no environment $environment."
  echo "Trocar a chave obriga a desinstalar o app da TV e entrar de novo. Se a chave já está lá, não precisa rodar este script."
  echo "Continue só para repetir uma gravação que falhou neste Codespace, ou para trocar a chave de propósito."
  read -r -p 'Para substituir, digite SUBSTITUIR e aperte Enter (só Enter cancela): ' answer || answer=
  [ "$answer" = SUBSTITUIR ] || stop "nada foi alterado."
fi

if [ -e "$file" ]; then
  keytool -list -keystore "$file" -alias tv -storepass:env TV_PASS > /dev/null 2>&1 || stop "a chave já existe e a senha não é a dela."
  echo "A chave já existe neste Codespace: vou só cadastrá-la de novo."
else
  umask 077
  keytool -genkeypair -keystore "$file" -storetype PKCS12 -alias tv -keyalg RSA -keysize 3072 -validity 10000 \
    -dname 'CN=AuraStream TV' -storepass:env TV_PASS -keypass:env TV_PASS > /dev/null 2>&1 || stop "o keytool não criou a chave."
fi

base64 -w0 "$file" | GH_TOKEN="$token" gh secret set ANDROID_TV_KEYSTORE --env "$environment" --repo "$repo" \
  || stop "não foi possível gravar o segredo: confira o token (README, passo 3)."
printf '%s' "$TV_PASS" | GH_TOKEN="$token" gh secret set ANDROID_TV_KEYSTORE_PASSWORD --env "$environment" --repo "$repo" \
  || stop "a senha não foi gravada: rode de novo."

echo "Pronto: os dois segredos estão no environment $environment."
echo "Guarde o arquivo $file e a senha. Impressão digital do certificado (pública):"
keytool -list -v -keystore "$file" -alias tv -storepass:env TV_PASS -J-Duser.language=en 2> /dev/null | grep 'SHA256:'
