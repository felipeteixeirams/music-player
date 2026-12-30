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
settings=$(curl -fsS "$api") || stop "o environment $environment não existe. Crie-o antes (README, passo 1)."
policies=$(curl -fsS "$api/deployment-branch-policies") || stop "o environment $environment não está restrito a branches escolhidos (README, passo 1)."
python3 -I -c '
import json, sys
rule = json.loads(sys.argv[1]).get("deployment_branch_policy") or {}
branches = [(p["name"], p.get("type", "branch")) for p in json.loads(sys.argv[2])["branch_policies"]]
sys.exit(0 if rule.get("custom_branch_policies") and branches == [("main", "branch")] else 1)
' "$settings" "$policies" || stop "o environment $environment precisa aceitar só o branch main (README, passo 1)."

read -r -s -p 'Senha da chave (cole e aperte Enter; não aparece): ' TV_PASS; echo
[ "${#TV_PASS}" -ge 12 ] || stop "a senha precisa de pelo menos 12 caracteres."
read -r -s -p 'Token do GitHub (cole e aperte Enter; não aparece): ' token; echo
[ -n "$token" ] || stop "sem token."
export TV_PASS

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
