# Chave de assinatura fixa do app de TV (TV-5)

Status: **decidido em 2026-12-30, não implementado.**

Do master [Design system](../../masters/design-system.md). Continua o [app de teste](android-tv-shell.spec.md).

Cada APK sai assinado com uma chave de depuração nova, então atualizar exige desinstalar e entrar de novo.

## Decisão (usuário, 2026-12-30)

Chave fixa guardada como segredo do GitHub. Recusado: continuar desinstalando.

- **AC1** WHEN um APK novo for instalado sobre um assinado com a chave fixa THEN a TV SHALL atualizar sem desinstalar, mantendo o login; o `versionCode` SHALL crescer a cada publicação.
- **AC2** A chave e a senha SHALL NOT aparecer no repositório, no log, em artefato nem no chat. Só o job que publica na `main` as usa.
- **AC3** IF o segredo não existir THEN a publicação SHALL NOT trocar o APK publicado por um assinado com outra chave; builds de PR seguem sem segredo.
- **AC4** O README SHALL dar ao usuário o passo a passo para criar a chave e cadastrar o segredo, avisando que perder a chave exige desinstalar de novo.
