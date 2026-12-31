# Jarvis na TV (Tizen)

`app/` é só uma casca: acha o celular na rede e mostra a tela que ele serve (`TvScreen.kt`). Por isso a tela se atualiza junto com o app do celular.

`python3 assinar.py` assina e grava `jarvis.wgt` nos assets do app Android, que a instala na TV (`Sdb.kt`).

`cert/` são os certificados públicos de desenvolvimento da Samsung, do pacote NuGet `Tizen.NET.Sdk` 1.2.1 (Apache-2.0). Não são segredo.
