<p align="center">
  <img src="https://raw.githubusercontent.com/XDFlavinho/GlupStreamXD/master/assets/icon.png" alt="GlupStreamXD" width="180">
</p>

<h1 align="center">GlupStreamXD</h1>

<p align="center">Transmita a tela do seu PC para até 10 espectadores, com chat, figurinhas e voz, sem cadastro.</p>

<p align="center">
  <img src="https://img.shields.io/badge/Electron-47848F?style=for-the-badge&logo=electron&logoColor=white" alt="Electron">
  <img src="https://img.shields.io/badge/JavaScript-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black" alt="JavaScript">
  <img src="https://img.shields.io/badge/WebRTC-333333?style=for-the-badge&logo=webrtc&logoColor=white" alt="WebRTC">
  <img src="https://img.shields.io/badge/Android-3DDC84?style=for-the-badge&logo=android&logoColor=black" alt="Android">
</p>

---

## Sobre o projeto

Transmita a tela do seu PC para até 10 espectadores, com chat, figurinhas e voz, sem cadastro. Na versão 2.2.1, qualquer participante aprovado pode transmitir, o convite tem código curto com aprovação do host e arquivos grandes vão direto entre os PCs.

Este projeto foi criado por Flavio, do XD-Flavio e da InfoTec EF. A ideia é simples: resolver problema de verdade, de forma prática, rápida e sem complicação.

## Funcionalidades

- Compartilhamento de tela para até 10 espectadores, por qualquer participante aprovado
- Áudio só do aplicativo escolhido no Windows 11, nunca o som do sistema inteiro
- Código curto de convite com aprovação do host, senha opcional e QR Code
- Chat com perfis, figurinhas, GIFs, emojis, respostas e reações
- Voz ao vivo e mensagens de áudio
- Transferência de arquivos grandes direto entre PCs, com SHA-256 e retomada
- Aplicativo Android para assistir e conversar
- 10 temas, incluindo Roxo & Creme da marca
- Sem cadastro e sem servidor dedicado próprio

## Tecnologias usadas

Electron + HTML/CSS/JavaScript puro + PeerJS/WebRTC no Windows; contêiner Java com WebView no Android. Ajudante nativo em C++ para o áudio por aplicativo.

---

## Documentação do projeto


# GlupStreamXD 2.2.1 — Windows e Android

Chat, figurinhas, transmissão de tela de qualquer participante aprovado, áudio **somente do aplicativo escolhido** (Windows 10 22H2/11 com loopback por processo), voz bidirecional por microfone, transferência direta de arquivos de qualquer tamanho e sala com código curto. Continua em Electron + HTML/CSS/JavaScript puro + PeerJS/WebRTC P2P, sem servidor de mídia próprio e sem cadastro.

> Esta é a versão **2.2.1**: revisão da 2.2.0 que corrige o áudio por aplicativo (`IAgileObject` + formato fixo/AUTOCONVERTPCM no helper, lista de apps no diálogo) e a voz em um sentido (âncora `<audio>` no host), mantendo F1–F5, as correções de tela C1 e as melhorias aprovadas (mais temas, QR Code do convite, respostas/reações no chat, exportar conversa e diagnóstico de rede) sobre a base 2.1.1. O protocolo de sala é o **4** — todos os participantes (PC e Android) precisam estar na 2.2.x (2.2.0 ou 2.2.1); versões anteriores à 2.2.0 não conversam.

## O que mudou

| Item | O que foi feito |
|---|---|
| **F1 — áudio por aplicativo** | Ajudante nativo `native/audio-helper.exe` (C++/WASAPI `ActivateAudioInterfaceAsync` + `VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK`). Lista os apps com sessão de áudio e medidor ao vivo; a captura é só do processo escolhido e entra na transmissão como uma trilha WebRTC separada. Trocar de aplicativo reinicia a captura sem cair da sala. O microfone da voz continua separado. **O som do sistema inteiro nunca é usado**: se o Windows não suportar captura por processo, o diálogo explica e a transmissão segue sem áudio do PC. **Corrigido no helper:** o callback de ativação responde `IAgileObject` e a inicialização usa formato fixo 48 kHz/2 canais/float 32 bits com `AUTOCONVERTPCM` (sem `GetMixFormat`, que o loopback por processo não implementa); a lista de apps do diálogo atualiza assim que o `watch` responde. Validado nesta máquina (Windows 10 19045): capturou só o processo do tom de 440 Hz ou só o de 1000 Hz, e na transmissão PC→PC o convidado recebeu 440 Hz em −31,5 dB contra −85,4 dB em 1000 Hz. |
| **F2 — código curto e aprovação** | O host gera um Peer ID `glup-NNNN` automático, exibido como `#NNNN`. O convite completo (`glupstreamxd://glup-…`) continua disponível em "Copiar convite". O convidado digita só os 4 dígitos (com ou sem `#`), ID ou convite; o host recebe um pedido com nome e foto e aceita ou recusa; sem resposta o pedido expira em 60 s. Senha opcional por sala. 5 códigos errados em 10 min bloqueiam novas tentativas no mesmo aparelho. Depois de 20 colisões o app usa `glup-<12 hexadecimal>` como fallback. |
| **F3 — qualquer participante transmite** | Todos os aprovados podem transmitir tela ou janela; a aba Transmissão mostra uma grade com um `<video>` por transmissão (própria e de terceiros). Cada bloco tem Ampliar/Voltar à grade, volume e Mudo individuais. O host pode parar a transmissão de qualquer pessoa e expulsar participantes sem derrubar a sala. O áudio do app (F1) viaja junto na chamada de mídia P2P. |
| **F4 — arquivos grandes direto entre PCs** | Botão **Arquivo** no chat: canal `RTCDataChannel` próprio (separado do chat), hash SHA-256 calculado no PC que envia, blocos de 256 KiB em fluxo com controle de janela, gravação em disco feita pelo processo principal (`main.js`) em pedaços, sem carregar o arquivo inteiro na memória. Diálogo de aceite com tamanho, remetente, pasta de destino e checagem de espaço; escolha de pasta pelo diálogo nativo; progresso, velocidade, cancelamento (apaga o parcial) e **retomada** automática (até 2 tentativas) ou manual pelo botão "Retomar" a partir do `.glup-part` guardado por 120 s. Não há limite de tamanho no protocolo. |
| **F5 — tela inicial "Como funciona"** | Diálogo na primeira abertura com 5 passos explicando o app, nome e foto opcionais (o convidado entra como "Visitante" se deixar em branco), opção "Não mostrar esta tela novamente" e botão "Começar". Nome/foto ficam só no `localStorage`; a foto é reduzida para 128 px e no máximo ~40 KB (WebP) e aparece na lista de participantes, no chat, na grade de transmissão e nos pedidos de entrada. A tela pode ser reaberta em Ajuda → "Abrir tela Como funciona". |
| **C1 — telas** | Ajustes de layout para janela pequena (820×600), média (1100×720), maximizada (1920×1080) e zoom 100/125/150%, além de celular em retrato (390×844), paisagem (844×390) e com o teclado aberto (390×500). A validação visual está registrada em `relatorios\RELATORIO-FINAL.md`; as capturas de tela vão no pacote de entrega. |
| **Paleta da marca** | Roxo `#441C5A` e bege/creme `#FBE3C1` aplicados em botões, marca, ícones, foco, seleção, avisos e tema claro. |
| **Novidades 2.2.1 — temas** | Agora são **10 temas**: Escuro (original), Roxo & Creme (marca), Claro, Creme & café, Azul meia-noite, Verde floresta, Oceano, Pôr do sol, Rosé e Alto contraste. A escolha fica salva no dispositivo (engrenagem → Tema). |
| **Novidades 2.2.1 — QR Code do convite** | Botão **QR Code** ao lado de "Copiar convite": gera no próprio computador (biblioteca MIT `qrcode-generator`, sem serviço externo) o QR do convite completo `glupstreamxd://glup-NNNN`, com o código curto, o link e o botão de copiar. |
| **Novidades 2.2.1 — chat** | **Responder** qualquer mensagem com citação (prévia no envio e no histórico), **reagir** com emojis fixos (👍 💜 😂 😮 🎉 👏; clicar de novo remove), **Exportar** a conversa da sessão para `.txt` UTF-8 e **Limpar** só neste aparelho. As reações trafegam validadas pelo protocolo 4 (sem forjar remetente). |
| **Novidades 2.2.1 — diagnóstico** | Em Estatísticas, botão **Copiar diagnóstico**: texto com estado, papel, pessoas, taxas, rotas ICE, RTT, perda, jitter, codec e limitação — sem senha, segredo da sala, código ou conteúdo de conversa. |

**Correção da voz em um sentido:** no host, a trilha remota do WebRTC só começa a ser decodificada quando um elemento de mídia a consome; como o host tocava só via WebAudio (`createMediaStreamSource`), o áudio do convidado não era decodificado (`inbound-rtp.totalSamplesReceived: 0`). Agora o host anexa um `<audio hidden muted autoplay>` à trilha remota (a audição e a mistura continuam no WebAudio; o elemento fica mudo para não duplicar o som) e o remove ao fechar a chamada; se o convidado sair e voltar à voz antes de a chamada antiga fechar, o host troca a chamada antiga pela nova. Teste de regressão em `tests\voice.cjs` (6/6) com microfone falso e `--mute-audio`: nas duas ordens de entrada o host decodifica amostras, mede RMS > 0 no WebAudio e o convidado ouve o host.

O restante da base 2.1.1 foi preservado: perfil, figurinhas, voz (microfone separado), estatísticas, ajuda/apoio (Pix com CRC conferido), temas, notificações, velocímetro de rede, atualização manual pelo GitHub e demais recursos.

## Limitações e avisos honestos

- **Áudio por aplicativo testado nesta máquina (Windows 10 22H2, build 19045), ainda não em Windows 11 nem com o Discord real.** Depois da correção do helper, `audio-helper.exe probe` responde `supported: true` (48 kHz, 2 canais, float 32 bits) também no Windows 10 19045, e a captura foi provada com dois tons ao mesmo tempo: o processo do tom de 440 Hz capturou só 440 Hz e o do tom de 1000 Hz capturou só 1000 Hz (0 nos demais bins). Na transmissão entre duas instâncias, o convidado recebeu o áudio do app do host (199.200 amostras) com 440 Hz em −31,5 dB e 1000 Hz em −85,4 dB. Se o Windows não suportar, o app continua avisando e transmitindo **sem áudio do PC** (nunca cai para loopback do sistema). Ainda falta o teste em Windows 11 e com o Discord real (agendamento com você); veja o roteiro abaixo.
- **APK Android recompilado com chave nova.** A chave de assinatura original do APK 2.1.1 não estava nos arquivos fornecidos. O APK desta entrega mantém o pacote `com.glupstreamxd.mobile`, agora versão `2.2.1` (versionCode 6), assinado com a mesma chave de desenvolvimento da 2.2.0 (gerada no build, em `android-source/signing/debug.keystore`, fora do Git e guardada no pacote de entrega): instalar por cima da 2.2.0 funciona; instalar por cima de um APK de chave diferente (como o 2.1.1) é recusado pelo Android — desinstale antes (isso apaga nome/foto locais) ou assine com a chave original, se você a tiver, usando `-KeyStore`.
- **Android testado no emulador oficial, ainda não em aparelho físico.** O APK 2.2.1 rodou no Android Emulator oficial (Android 16 / API 36, x86_64, WebView 133) e conversou de verdade com o PC 2.2.1: entrada por código curto, aprovação, chat com resposta e reação, cópia de código/convite/diagnóstico, exportação da conversa em `.txt` em Downloads, 10 temas, transmissão recebida e saída sem derrubar a sala (9/9 passos em `relatorios\provas\android-interop.txt`). Testes em aparelho físico (câmera/QR, seletor de fotos nativo, teclado real) ainda são recomendados.
- **Android é espectador.** Continua sem transmitir tela, sem áudio por aplicativo (é recurso do Windows), sem microfone/voz e sem envio de arquivos grandes (o botão fica desabilitado). O Android entra por código curto, pede aprovação, conversa (texto, figurinhas, resposta, reações, exportar `.txt`), copia código/convite/diagnóstico, vê a grade/foco e recebe as mesmas figurinhas/perfil. No Android 10+ a conversa exportada vai para **Downloads**; no Android 8/9 fica na pasta de Downloads do próprio app.
- **Versões anteriores à 2.2.0 não conversam com a 2.2.1.** O protocolo mudou para a versão 4 na 2.2.0 (aprovação, streams de convidado, transferências) e a 2.2.1 mantém o mesmo protocolo. Atualize todos para 2.2.1 (PC e Android).
- **Windows:** o instalador não tem assinatura comercial (como antes). O SmartScreen pode avisar. O app não tem telemetria nem cadastro; a consulta de atualização é manual e só lê a Release mais recente do GitHub.
- **Ainda não incluído desta lista de sugestões:** bandeja/atalhos globais, fila persistente de arquivos entre sessões, transferência de host/moderação avançada, Android emissor de tela, configuração de LAN/TURN, gravação, anotações e perfis de sala.

## Instalar e usar (Windows)

1. Rode o instalador `GlupStreamXD-2.2.1-x64-Setup.exe` (anexado na Release v2.2.1) ou `npm install` + `npm start` pelo fonte.
2. Primeira abertura: leia "Como funciona", preencha nome/foto se quiser e clique em **Começar**.
3. **Criar Sala**: o app mostra o código curto (`#1234`), o ID completo (`glup-1234`) e o botão **Copiar convite**. A senha é opcional.
4. Convide a pessoa: ela digita **só o código curto** (com ou sem `#`) em "Entrar em Sala". O host recebe o pedido com nome/foto para **Aceitar** ou **Recusar**.
5. Na aba **Transmissão**, clique em **Áudio do aplicativo** para escolher um app com som (Windows 10 22H2/11 com loopback por processo) ou **Sem áudio do PC**. Depois clique em **Iniciar Transmissão** e escolha tela/janela. Qualquer participante aprovado pode transmitir; as transmissões aparecem em grade.
6. No chat, **Arquivo** envia um arquivo direto para outro participante (ou para todos): quem recebe vê o diálogo de aceite com tamanho, espaço livre e pasta de destino. O arquivo só é confirmado quando o SHA-256 bate.
7. O host pode parar a transmissão de qualquer pessoa (botão **Parar** no bloco) e expulsar participantes em **Participantes**.

### Teste de áudio real (com você — Windows 10 22H2 ou 11)

> **Atenção:** este teste toca tons de verdade nos alto-falantes. Use volume baixo e fones se estiver testando perto de alguém.

1. Abra um app que toque um tom de 440 Hz (por exemplo um arquivo de teste no player de sua preferência — "jogo") e outro tocando 1000 Hz ("intruso").
2. No GlupStreamXD, aba Transmissão → **Áudio do aplicativo** → escolha o app do tom de 440 Hz; o medidor deve subir e o nome deve aparecer em "Áudio do aplicativo".
3. Em outro PC na sala, ouça: deve entrar só o tom de 440 Hz, nunca o de 1000 Hz nem notificações do sistema.
4. Troque para o app do 1000 Hz durante a transmissão: a captura reinicia sem derrubar a sala e o 440 Hz para de sair.
5. Teste o microfone separadamente em **Entrar na voz**.

Se o Windows não suportar, verá o aviso "Este Windows não permite isolar o áudio por aplicativo…" e a transmissão segue sem áudio do PC.

## Android

Instale `android\GlupStreamXD-Android-2.2.1.apk` (também disponível em Ajuda → Salvar APK Android no PC). Se você tem o APK 2.2.0 (mesma chave), pode instalar por cima; se tem uma versão com a chave antiga (2.1.1 ou anterior), desinstale antes e instale de novo. No app: leia "Como funciona", entre com o código curto, aguarde o host aceitar e participe do chat e da transmissão.

## Segurança

- `contextIsolation` ligado, `nodeIntegration` desligado, `sandbox` ligado, preload restrito com API mínima (`window.desktop`), navegação/abertura externa bloqueada e só domínios permitidos.
- Todo IPC confere se veio da janela confiável; transferências só gravam em `Downloads` ou em pasta escolhida pelo usuário no diálogo nativo; nunca executam nem abrem o arquivo recebido.
- Toda mensagem recebida (chat, perfil, stream, transferência) é validada; chamadas de mídia e conexões de transferência exigem participante aprovado + `sessionSecret` da sala; nomes/textos são inseridos com `textContent` (sem HTML), fotos restritas a PNG/JPEG/WebP em data URL até 60 KB; SVG e URLs externas são recusadas.
- Logs do app não gravam senha, segredo da sala, chat nem conteúdo de arquivos. Nenhuma telemetria nova foi adicionada (mantém só a consulta manual de atualização pelo GitHub já existente).

## Testes desta versão

| Teste | Resultado | Prova |
|---|---|---|
| Unitários (`npm test`) | **15/15** — protocolo 4, código curto e bloqueio de tentativas, sessão/aprovação, resposta/reação validadas, Pix CRC, estatísticas | `relatorios/provas/unitarios.txt` |
| E2E oculto (`npm run test:e2e`) | **22/22** — F1–F5, QR Code, 10 temas, resposta/reação, exportar/diagnóstico, transferências de 18/64/96 MB; F1 agora valida o caminho suportado (aviso oculto e lista de apps) | `relatorios/provas/e2e.txt` |
| Voz bidirecional (`npm run test:voice`) | **6/6** — host e convidado reais com microfone falso e `--mute-audio` (silencioso): host decodifica o convidado e mede RMS > 0 no WebAudio, convidado ouve o host, sair/voltar e as duas ordens de entrada, sem erros de página | `relatorios/provas/voz.txt` |
| Áudio por aplicativo (provas locais) | `probe` → `supported: true` no Windows 10 19045; captura isolada 440 Hz × 1000 Hz; transmissão PC→PC com espectro 440 Hz −31,5 dB × 1000 Hz −85,4 dB | `relatorios/provas/audio-aplicativo.txt` |
| Primeiro plano (`tests/foreground.cjs`) | **10/10** — duas janelas visíveis, QR, temas, chat, exportação, QR no layout de celular | `relatorios/provas/foreground.txt` |
| Android real × PC (`tests/android-interop.cjs`) | **9/9** — APK 2.2.1 no emulador oficial Android 16 contra o PC 2.2.1 (inclui copiar código/diagnóstico e exportar conversa em Downloads) | `relatorios/provas/android-interop.txt` |
| Pacote buildado e instalador NSIS | `win-unpacked` e instalação silenciosa abrem, mostram "Como funciona", trazem `audio-helper.exe` e o APK 2.2.1; desinstalação limpa | `relatorios/provas/pacote-buildado.txt`, `pacote-instalado.txt` |
| APK | `aapt2`: `com.glupstreamxd.mobile`, versionCode 6, versionName 2.2.1, minSdk 26, targetSdk 36; `apksigner`: v2/v3 válidos | `relatorios/provas/apk-aapt.txt`, `apk-assinatura.txt` |

Capturas de tela: 13 "antes", 61 "depois", 15 de melhorias e 11 do emulador Android (no pacote de entrega, pasta `4-PROVAS-E-PRINTS`).

## Desenvolvimento e testes

Requisitos: Windows 10/11 x64, Node 22.12+ (recomendado 24), npm; para o ajudante nativo, Visual Studio Build Tools (MSVC) + Windows SDK; para o APK, JDK 17+ e Android SDK Build Tools 36.0.0 + Platform 36 (o `android-source\build.ps1` não usa Gradle).

```powershell
npm.cmd install
npm.cmd start
npm.cmd test            # testes unitários (protocolo 4, perfis, Pix, estatísticas)
npm.cmd run test:e2e    # duas instâncias Electron ocultas: F1-F5 + chat + transferência 18/64/96 MB + QR/reações
npm.cmd run test:voice  # duas instâncias Electron ocultas com microfone falso e --mute-audio (não sai som nos alto-falantes)
node tests\foreground.cjs # duas janelas visíveis: temas, QR, resposta/reação e capturas em relatorios\prints\novos
npm.cmd run test:prints # capturas depois em 820x600/1100x720/1920x1080, zooms 100/125/150% e mobile
npm.cmd run build       # instalador NSIS em dist\
```

- Os testes e2e/prints usam `GLUP_TEST=1` (janela oculta) e `--user-data-dir` temporário; nada toca o seu perfil real nem os seus Downloads. O `tests\foreground.cjs` roda com janela visível e também usa perfil temporário.
- `tests\prints-antes.cjs` gera os prints "antes" a partir do app 2.1.1 original extraído (defina `GLUP_ANTES_DIR` apontando para uma cópia extraída com a janela oculta).
- Ajudante nativo: `native\audio-helper.cpp`; para recompilar use `native\build.ps1` (chama o `cl.exe` do MSVC; o `audio-helper.exe` pronto fica em `native\audio-helper.exe` e é copiado para `resources\native` pelo instalador).
- Android: `powershell -NoProfile -ExecutionPolicy Bypass -File android-source\build.ps1 -JavaHome <jdk> -BuildTools <build-tools-36> -PlatformJar <android-36\android.jar>`. Saída em `android-source\dist\GlupStreamXD-Android-2.2.1.apk`, depois copiada para `android\`.
- O fonte é carregado por `renderer\index.html` (CSP própria) e a janela é criada em `main.js` com `preload.js`.

## Pastas

- `main.js`, `preload.js` — processo principal e ponte restrita.
- `renderer\` — interface e protocolo (`peer.js` = protocolo 4; `audio.js`/`pcm-worklet.js` = F1; `stream.js` = F3; `files.js` = F4; `join.js` = F2/F5; `chat.js` = chat com resposta/reações/exportar; `stats.js` = estatísticas/diagnóstico; `ui.css` = estilos novos/C1; `themes.css` = paleta/temas; `vendor\qrcode.min.js` = gerador de QR local).
- `native\` — ajudante C++ do áudio por aplicativo e `build.ps1`.
- `android-source\` — projeto Android (WebView + Java) e `build.ps1`.
- `android\GlupStreamXD-Android-2.2.1.apk` — APK embutido no instalador.
- `tests\` — testes unitários, e2e, voz (`voice.cjs`), foreground, prints, packaged e smoke. O `voice.cjs` usa `--mute-audio` e não sai som nos alto-falantes; o teste manual de áudio por aplicativo toca tons de verdade (use volume baixo).
- `relatorios\` — relatório final e provas dos testes (`relatorios\provas\`). As capturas de tela (antes/depois, melhorias e Android) ficam no pacote de entrega, fora do repositório, para não pesar no Git.

---

## Apoie o projeto

Se este projeto te ajudou e você quiser apoiar meu trabalho, qualquer valor ajuda demais. Obrigado!

<p>
  <a href="https://livepix.gg/xdflaviooo"><img src="https://img.shields.io/badge/LivePix-Doar-7C3AED?style=for-the-badge&logo=pix&logoColor=white" alt="Doar pelo LivePix"></a>
  <a href="https://www.paypal.com/donate/?business=VADDFNG6AF3D8&no_recurring=0&item_name=Obrigado+pela+sua+ajuda&currency_code=BRL"><img src="https://img.shields.io/badge/PayPal-Doar-00457C?style=for-the-badge&logo=paypal&logoColor=white" alt="Doar pelo PayPal"></a>
  <img src="https://img.shields.io/badge/Pix-Copia_e_Cola-32BCAD?style=for-the-badge&logo=pix&logoColor=white" alt="Pix Copia e Cola">
</p>

- **LivePix:** https://livepix.gg/xdflaviooo
- **PayPal:** https://www.paypal.com/donate/?business=VADDFNG6AF3D8&no_recurring=0&item_name=Obrigado+pela+sua+ajuda&currency_code=BRL
- **Pix Copia e Cola:** copie o código abaixo e cole no aplicativo do seu banco.

```text
00020126360014br.gov.bcb.pix0114+55169940941255204000053039865802BR5910F3D_STUDIO6009Sao Paulo610901227-20062240520daqr11985267866003686304367B
```

## Quem fez

Sou Flavio, criador do canal XD-Flavio e da InfoTec EF, de Patrocínio Paulista/SP. Trabalho com informática, manutenção de computadores e criação de ferramentas simples pro dia a dia. Meus projetos nascem da minha própria necessidade: fazer mais com pouco, sem gastar dinheiro à toa e sem enrolação. Se funciona pra mim, pode funcionar pra você também.

## Minhas redes

<p>
  <a href="https://www.youtube.com/@xd-flavio"><img src="https://img.shields.io/badge/YouTube-XD--Flavio-FF0000?style=for-the-badge&logo=youtube&logoColor=white" alt="YouTube XD-Flavio"></a>
  <a href="https://www.instagram.com/_xd_flavio_"><img src="https://img.shields.io/badge/Instagram-@_xd__flavio_-E4405F?style=for-the-badge&logo=instagram&logoColor=white" alt="Instagram"></a>
  <a href="https://www.tiktok.com/@xdflavio"><img src="https://img.shields.io/badge/TikTok-@xdflavio-000000?style=for-the-badge&logo=tiktok&logoColor=white" alt="TikTok"></a>
  <a href="https://www.facebook.com/infotecef"><img src="https://img.shields.io/badge/Facebook-InfoTec_EF-1877F2?style=for-the-badge&logo=facebook&logoColor=white" alt="Facebook InfoTec EF"></a>
  <a href="https://github.com/XDFlavinho"><img src="https://img.shields.io/badge/GitHub-XDFlavinho-181717?style=for-the-badge&logo=github&logoColor=white" alt="GitHub"></a>
</p>

- **Canal:** [XD-Flavio no YouTube](https://www.youtube.com/@xd-flavio)
- **Instagram:** [@_xd_flavio_](https://www.instagram.com/_xd_flavio_)
- **TikTok:** [@xdflavio](https://www.tiktok.com/@xdflavio)
- **Facebook:** [InfoTec EF](https://www.facebook.com/infotecef)
- **Site de ofertas:** [Achadinhos XD-Flavio](https://achadinhos-xdflavio.pages.dev/)
- **Site de serviços:** [InfoTec EF](https://infotec-ef.pages.dev/)

---

<p align="center">Feito por Flavio — XD-Flavio / InfoTec EF</p>
