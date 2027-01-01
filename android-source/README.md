# GlupStreamXD Android 2.2.0

Cliente Android (WebView) para entrar nas salas do GlupStreamXD 2.2.0 no Windows como espectador: chat, figurinhas, áudio recebido da transmissão, estatísticas, ajuda/apoio e perfil local.

## O que mudou nesta versão

- Assets web sincronizados com o PC 2.2.0 (protocolo 4): código curto `#NNNN`, pedido de aprovação do host, transmissões em grade com foco/volume/mudo, tela inicial "Como funciona" com nome/foto opcionais, paleta roxo `#441C5A` / creme `#FBE3C1`, temas extras (10 no total), QR Code do convite, resposta/reações/exportar no chat e diagnóstico copiável.
- Links de convite `glupstreamxd://glup-NNNN` (4 dígitos) aceitos no Java e na ponte de cópia.
- `versionName 2.2.0`, `versionCode 5`; manifest e script de build sem Gradle continuam iguais.
- O Android continua **somente espectador**: não transmite tela, não captura áudio por aplicativo (recurso exclusivo do Windows) e não envia arquivos grandes (botão desabilitado).

## Instalar e conectar

1. O APK foi assinado com uma **chave de desenvolvimento nova** (a chave original não estava nos arquivos recebidos). Por isso, se houver versão anterior instalada, desinstale-a antes (isso apaga perfil/foto locais) e instale `GlupStreamXD-Android-2.2.0.apk`.
2. No PC, atualize também para o GlupStreamXD 2.2.0 desta entrega. O protocolo 4 não conversa com versões antigas.
3. No PC, crie a sala; no Android, digite o código curto (ex.: `4405`) em **Entrar em Sala** e aguarde o host aceitar.
4. Nome e foto são opcionais (a tela "Como funciona" aparece na primeira abertura). O host inicia a transmissão e o vídeo abre na aba Transmissão; qualquer pessoa aprovada (no PC) também pode transmitir e o Android vê todos os blocos.

Requisitos: Android 8+ e Android System WebView atualizado. O APK é universal, sem bibliotecas nativas por CPU, e não foi testado em aparelho físico nesta entrega — o layout foi validado em Chromium com os mesmos assets (retrato, paisagem e teclado) e o build foi verificado com `aapt` e `apksigner`.

## Compilar

Requer JDK 17+ e Android SDK Build Tools 36.0.0 + Platform 36 (sem Gradle):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File build.ps1 -JavaHome <caminho-jdk> -BuildTools <caminho-build-tools-36> -PlatformJar <caminho-android-36\android.jar>
```

Saída: `dist\GlupStreamXD-Android-2.2.0.apk`. A chave de desenvolvimento fica em `signing\debug.keystore` (ignorada pelo git; guarde-a para futuras atualizações com a mesma assinatura). Para usar a chave original, se disponível, passe `-KeyStore`.

Os assets em `app\src\main\assets\web` são cópias dos arquivos de `renderer\` do projeto Windows (com `data-mobile="true"` no `<html>`). O código Java está em `app\src\main\java\com\glupstreamxd\mobile\MainActivity.java`.
