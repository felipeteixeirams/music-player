# Chave de assinatura fixa do app de TV (TV-5)

Status: **implementado em 2026-12-30; o usuário ainda precisa criar o environment e a chave; a conferir no GitHub e na TV.**

Do master [Design system](../../masters/design-system.md). Continua o [app de teste](android-tv-shell.spec.md).

Cada APK sai assinado com uma chave de depuração nova, então atualizar exige desinstalar e entrar de novo.

## Decisão (usuário, 2026-12-30)

Chave fixa guardada como segredo do GitHub. Recusado: continuar desinstalando.

- **AC1** WHEN um APK novo for instalado sobre um assinado com a chave fixa THEN a TV SHALL atualizar sem desinstalar, mantendo o login; o `versionCode` SHALL crescer a cada publicação.
- **AC2** A chave e a senha SHALL NOT aparecer no repositório, no log, em artefato nem no chat. Só o job que publica na `main` as usa.
- **AC3** IF o segredo não existir THEN a publicação SHALL NOT trocar o APK publicado por um assinado com outra chave; builds de PR seguem sem segredo.
- **AC4** O README SHALL dar ao usuário o passo a passo para criar a chave e cadastrar o segredo, avisando que perder a chave exige desinstalar de novo.

## Como ficou (2026-12-30)

- O job `apk` compila como antes, sem segredo, com `versionCode` igual ao número da execução do workflow. O job `publish` (só `main`, sem checkout) assina de novo com o `apksigner` do runner usando `ANDROID_TV_KEYSTORE` (PKCS12 em base64, alias `tv`) e `ANDROID_TV_KEYSTORE_PASSWORD`, do environment `tv-release`, e recusa um `versionCode` que não seja maior que o publicado.
- Sem os dois segredos o job termina verde com um aviso e não troca o APK; com só um, ou senha errada, falha sem trocar.
- A chave é criada pelo usuário num Codespace com [create-key.sh](../../../native/android-tv/signing/create-key.sh); o [README](../../../native/android-tv/README.md#chave-de-assinatura-fixa) tem o passo a passo.
- Substitui, no [app de teste](android-tv-shell.spec.md), a publicação a partir de `feat/TVAPP-1` e o "sem segredo" da publicação.
- Limite: quem altera a `main` altera o workflow e alcança a chave.
