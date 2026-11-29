#!/usr/bin/env bash
# Verificação local espelhada do job "static" do CI (.github/workflows/ci.yml).
# Roda na ordem do CI: tipos, testes unitários e build com segredos de mentira (que não podem sair do bundle).
# O ponta a ponta (npm run test:e2e -- --trace off) não entra aqui: roda quando a mudança toca código (regra no AGENTS.md).
set -euo pipefail
cd "$(dirname "$0")/.."
# Pressupõe `npm ci` já feito (o CI roda `npm ci` antes; depois de mudar dependências, rode-o localmente).

npm run lint
npm test

# Mesmos nomes que o CI usa; os valores são falsos. Os três primeiros são segredos e não podem chegar a dist/.
export DATABASE_SUPABASE_SERVICE_ROLE_KEY=canary-service-role-key-4f9a1c
export DATABASE_SUPABASE_JWT_SECRET=canary-jwt-secret-7b2e5d
export DATABASE_POSTGRES_PASSWORD=canary-postgres-password-9c3d8e
export DATABASE_VITE_SUPABASE_URL=https://canarycanarycanary00.supabase.co
export DATABASE_VITE_SUPABASE_ANON_KEY=canary-anon-key-public-2a6b
export CANARY_SECRET_VARS=DATABASE_SUPABASE_SERVICE_ROLE_KEY,DATABASE_SUPABASE_JWT_SECRET,DATABASE_POSTGRES_PASSWORD
export CANARY_PUBLIC_VARS=DATABASE_VITE_SUPABASE_URL,DATABASE_VITE_SUPABASE_ANON_KEY

npm run build
node scripts/check-bundle.mjs dist
echo "verify: tipos, testes e build com bundle limpo."
