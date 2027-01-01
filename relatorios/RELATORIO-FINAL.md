# Relatório final — GlupStreamXD 2.2.1 (revisão da 2.2.0: F1–F5, C1, paleta e melhorias)

Data: 01/01/2027  
Base: GlupStreamXD 2.1.1 recuperado do EXE/APK entregue (com autorização do Flavio), pois o zip de fonte enviado era 2.0.1. Fonte original preservado em `originais\`; trabalho em `trabalho\GlupStreamXD-2.1.1`.  
Esta entrega é a **2.2.1**: revisão da 2.2.0 que mantém F1–F5, correções de tela C1, paleta e as melhorias aprovadas (mais temas, QR Code do convite, resposta/reações/exportar no chat, diagnóstico copiável) e traz as correções do áudio por aplicativo (helper `IAgileObject` + formato fixo/AUTOCONVERTPCM, lista de apps no diálogo) e da voz em um sentido (âncora `<audio>` muda no host), com a versão interna, APK e instalador em 2.2.1. Nada foi publicado nem substituiu release do GitHub.

## 1. O que foi entregue

| Item | Entrega | Onde |
|---|---|---|
| **F1 — áudio só do aplicativo** | Ajudante nativo em C++/WASAPI (`ActivateAudioInterfaceAsync` + `VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK`), modos `probe`, `watch --exclude-root` e `capture --pid`. Lista de apps com sessão de áudio e medidor ao vivo; captura isolada por processo em trilha WebRTC separada; troca de app reinicia a captura sem derrubar a sala. Microfone independente. **Sem loopback do sistema em nenhum caminho.** Se o Windows não suporta, o diálogo explica e a transmissão segue sem áudio do PC. **Corrigido (pós-print do Flavio):** o callback de ativação responde `IAgileObject` (antes faltava → `E_ILLEGAL_METHOD_CALL 0x8000000E` no Win10/11) e a inicialização usa `WAVEFORMATEX` fixo 48 kHz/2ch/float 32 bits com `AUTOCONVERTPCM` (antes chamava `GetMixFormat` → `E_NOTIMPL 0x80004001` no loopback por processo); o diálogo agora mostra a etapa/HRESULT no aviso e a lista de apps é redesenhada quando o `watch` responde. | `native\audio-helper.cpp`, `native\audio-helper.exe`, `renderer\audio.js`, `renderer\pcm-worklet.js`, `main.js` |
| **Correção — voz em um sentido** | O host recebia a trilha remota do WebRTC mas só a ligava ao WebAudio (`createMediaStreamSource`), e o Chromium não decodificava o áudio (`inbound-rtp.totalSamplesReceived: 0`, RMS 0); o convidado ouvia o host porque usava `new Audio()`. Agora o host anexa um `<audio hidden muted autoplay>` à trilha remota (a audição e a mistura continuam no WebAudio; o elemento fica mudo para não duplicar som) e o remove em `close()`; se o convidado sair e voltar à voz, a chamada antiga é substituída pela nova. | `renderer\voice.js` (e cópia Android), `tests\voice.cjs` |
| **F2 — código curto + aprovação** | Peer ID `glup-NNNN` automático exibido como `#NNNN` (aceita com/sem `#`, ID ou convite). Pedido de entrada com nome/foto vai ao host, que aceita ou recusa; convidado fica em "Aguardando o host aceitar…" com "Cancelar pedido". Senha opcional. Bloqueio de 5 códigos errados em 10 min no aparelho. Fallback `glup-<12hex>` após 20 colisões. Convite completo preservado em "Copiar convite". | `renderer\peer.js` (protocolo 4), `renderer\join.js`, `renderer\app.js` |
| **F3 — qualquer participante transmite** | Todos os aprovados transmitem tela/janela; grade `#stream-grid` com um `<video>` por transmissão, ampliar/foco, volume e mudo por bloco, "Parar" disponível ao host para transmissão de terceiros, host expulsa participante, encerra a sala. Continua P2P, sem servidor de mídia. | `renderer\stream.js`, `renderer\peer.js`, `renderer\app.js`, `renderer\ui.css` |
| **F4 — arquivos grandes direto** | `RTCDataChannel` próprio (`serialization:'binary'`), separado do chat; oferta → aceite → blocos de 256 KiB em fluxo com janela de 3 MiB → conferência SHA-256 calculado no envio. Gravação em disco pelo processo principal, sem carregar o arquivo inteiro. Escolha de pasta pelo diálogo nativo; parcial `.glup-part`; progresso/velocidade; cancelar apaga o parcial; retomada automática (2 tentativas) e botão "Retomar" (parcial guardado 120 s); recusa não grava nada. Sem limite de tamanho no protocolo. | `renderer\files.js`, `main.js`, `preload.js`, `renderer\chat.js` |
| **F5 — tela inicial "Como funciona"** | Diálogo na primeira abertura com 5 passos; nome e foto opcionais persistidos em `localStorage`; foto reduzida para 128 px e ≤ ~40 KB (WebP); aparece em participantes, chat, grade e pedidos; opção "Não mostrar esta tela novamente"; reabre em Ajuda. | `renderer\join.js`, `renderer\index.html`, `renderer\app.js`, `renderer\extras.js` |
| **C1 — telas** | Correções para 820×600, 1100×720, 1920×1080, zoom 100/125/150% e mobile (retrato 390×844, paisagem 844×390, teclado 390×500). 61 prints "depois" + 13 "antes". | `renderer\ui.css`, `renderer\style.css`, `renderer\index.html`, `relatorios\prints\` |
| **Paleta pedida** | Roxo `#441C5A` e bege/creme `#FBE3C1` aplicados em botões, marca/logo, ícones, foco, seleção, avisos, barras de progresso, faixas de destaque, tema claro e gráficos. Tema escuro mantém o fundo metálico original `#121212` com os novos destaques. | `renderer\themes.css`, `renderer\style.css`, `renderer\ui.css`, `renderer\stats.js` (e cópia Android) |
| **Novo — 10 temas** | Escuro (original), **Roxo & Creme** (marca), Claro, Creme & café, Azul meia-noite, Verde floresta, Oceano, Pôr do sol, Rosé e Alto contraste. Escolha salva em `localStorage` (`glup-theme`); funciona no PC e no APK. | `renderer\themes.css`, `renderer\enhancements.js`, `renderer\index.html` |
| **Novo — QR Code do convite** | Botão **QR Code** gera localmente (biblioteca MIT `qrcode-generator` 2.0.4, vendorizada em `renderer\vendor\qrcode.min.js`) a imagem do convite `glupstreamxd://glup-NNNN`; diálogo mostra QR, `#NNNN · glup-NNNN`, o link completo e "Copiar convite". Nada é enviado a serviço externo; CSP permite apenas `data:` local. | `renderer\app.js`, `renderer\index.html`, `renderer\vendor\qrcode.min.js`, `renderer\ui.css` |
| **Novo — chat** | **Responder** com citação (prévia na barra de resposta e no histórico), **reagir** com 👍 💜 😂 😮 🎉 👏 (clique de novo remove; contagem e nomes no tooltip), **Exportar** a conversa da sessão em `.txt` UTF-8 (diálogo nativo `save-file`) e **Limpar** local. Mensagens `chat`/`sticker` ganharam `id`; novo tipo `reaction` validado e retransmitido pelo protocolo 4 (sem forjar remetente; emoji fora da lista e ids inválidos recusados). | `renderer\peer.js`, `renderer\chat.js`, `renderer\index.html`, `renderer\ui.css` |
| **Novo — diagnóstico** | Em Estatísticas, **Copiar diagnóstico**: versão, estado, papel, pessoas, taxas, total, áudio do app, rotas ICE, RTT, perda, jitter, codec e limitação. Sem senha, `sessionSecret`, id/código da sala ou conteúdo de conversas; nada de telemetria nova. | `renderer\stats.js`, `renderer\index.html`, `main.js` (`save-file` reaproveitado) |

Preservados: perfil, figurinhas, voz por microfone, estatísticas, ajuda/apoio (Pix CRC), temas, notificações, velocímetro, atualização manual. Nenhuma função removida. Itens da lista de sugestões **ainda não incluídos**: bandeja/atalhos globais, fila persistente de arquivos entre sessões, transferência de host/moderação avançada, Android emissor de tela, configuração de LAN/TURN, gravação, anotações e perfis de sala.

## 2. Provas de teste

| Prova | Resultado | Arquivo |
|---|---|---|
| Testes unitários (`node --test tests/*.test.cjs`) | **15/15** — protocolo 4, código curto, sessão, resposta/reação validadas, Pix CRC, estatísticas | `provas\unitarios.txt` |
| E2E oculto Electron (`node tests\e2e.cjs`) | **22/22** — ver lista abaixo | `provas\e2e.txt` |
| Voz bidirecional (`npm run test:voice`) | **6/6** — host e convidado reais com microfone falso e `--mute-audio`: host decodifica o convidado e mede RMS > 0 no WebAudio, convidado ouve o host, sair/voltar e as duas ordens de entrada, sem erros de página | `provas\voz.txt` |
| Áudio por aplicativo (provas locais, Windows 10 19045) | `probe` → `supported: true` (48 kHz/2/float); `watch` lista apps com medidor; captura isolada 440 Hz × 1000 Hz; transmissão PC→PC com 199.200 amostras recebidas e espectro 440 Hz −31,5 dB × 1000 Hz −85,4 dB | `provas\audio-aplicativo.txt` |
| Teste em primeiro plano (`node tests\foreground.cjs`) | **10/10** — 2 janelas visíveis: QR, 10 temas, resposta/reação, exportar/diagnóstico, QR mobile | `provas\foreground.txt` |
| Android ↔ PC real (`node tests\android-interop.cjs`) | **9/9** — APK 2.2.1 no emulador oficial Android 16 (API 36, WebView 133, x86_64) + Electron 2.2.1 no PC: entrada por código, aprovação, chat com citação/reação, cópia de código/convite/diagnóstico, exportação da conversa em `.txt` em Downloads, 10 temas, transmissão recebida ao vivo (320×180 nesta revisão; 480×270 na rodada anterior), saída sem derrubar o host | `provas\android-interop.txt`, `provas\android-emulador.txt` |
| Pacote `dist\win-unpacked` | abre oculto, versão 2.2.1, "Como funciona", helper e APK 2.2.1 nos recursos, cores `#441C5A`/`#FBE3C1`, sem erro de console | `provas\pacote-buildado.txt` |
| Instalador NSIS | instalação silenciosa em pasta temporária (exit 0), EXE instalado abre e passa a mesma fumaça, APK instalado com SHA-256 idêntico ao gerado, desinstalação removeu a pasta | `provas\pacote-instalado.txt` |
| APK Android | `aapt2`: `com.glupstreamxd.mobile`, versionCode 6, versionName 2.2.1, minSdk 26, targetSdk 36; `apksigner verify`: v2/v3 verdadeiros, 1 signer, certificado SHA-256 `38dc5b59…82af0b` | `provas\apk-aapt.txt`, `provas\apk-assinatura.txt` |
| Prints | 61 "depois" (`prints\depois`), 13 "antes" (`prints\antes`), 15 melhorias (`prints\novos`), 11 emulador Android (`prints\android-2.2.1`) | — |

Passos do E2E (todos PASS): "Como funciona" na primeira abertura; perfil opcional com foto 128×128 (~815 bytes); criação de sala com código curto `#NNNN`; convidado digitando só os 4 dígitos e aguardando; host aceitando; chat nos dois sentidos; QR Code local com link completo; 10 temas salvos; resposta com citação; reação 💜 adicionada e removida nos dois lados; exportar conversa + diagnóstico sem senha/segredo/chat; F1 validando o caminho suportado (`probe` `supported: true`, aviso de não suportado oculto, lista de apps visível) e **não** usando áudio do sistema; host transmitindo e convidado recebendo vídeo; convidado transmitindo e host recebendo (P2P direto); host parando a transmissão do convidado sem derrubar a sala; foco e volume/mudo por bloco; host parando a própria transmissão; F4 envio de 18 MB em fluxo com SHA-256 conferido; cancelamento apagando o parcial (arquivo de 96 MB); queda forçada em 64 MB retomando de 0,3 MB e concluindo com SHA-256 válido; recusa sem gravar arquivo; envio no sentido inverso.

Passos do teste Android real (todos PASS): abertura do APK 2.2.1 com "Como funciona" e versão 2.2.1; PC cria sala `#NNNN` e mostra QR; Android entra com o código curto e o pedido chega ao PC com o nome "Android Emulador"; host aceita e conectam P2P; mensagem do Android chega ao PC, resposta do PC com citação aparece no Android, reação 💜 do Android aparece no PC; a ponte nativa aceita copiar código curto `#1234`, convite, diagnóstico e recusa texto acima de 8000 caracteres, o botão "Copiar diagnóstico" confirma, e "Exportar" grava `/sdcard/Download/glup-conversa-…txt` com as mensagens da sessão (conferido por `adb`); 10 temas no seletor do APK e aplicação de Roxo & Creme; PC transmite e o WebView do APK recebe vídeo ao vivo (`tracks=video`; 320×180 nesta revisão, 480×270 na rodada anterior); Android sai e o PC continua na sala (`waiting`, 1 membro).

## 3. Limitações honestas (o que NÃO foi testado ou não funciona igual)

1. **Áudio real por aplicativo foi provado nesta máquina (Windows 10 22H2, build 19045) depois da correção do helper, mas ainda falta o teste com o Discord real, a troca de app ao vivo e um Windows 11 físico.** Causa raiz encontrada com o print do Flavio: faltava `IAgileObject` no callback de ativação (`QueryInterface` → `E_ILLEGAL_METHOD_CALL 0x8000000E`) e o helper chamava `GetMixFormat`, que o loopback por processo não implementa (`E_NOTIMPL 0x80004001`). Corrigido: `IAgileObject` + formato fixo 48 kHz/2ch/float 32 bits com `AUTOCONVERTPCM`. Provas locais: `probe` → `supported: true`; `watch` lista os apps (Discord, ffplay, Electron etc.) com medidor; `capture --pid` de dois `ffplay` simultâneos deu 440 Hz só no processo do tom 440 e 1000 Hz só no do tom 1000 (0 nos demais bins); na transmissão entre duas instâncias Electron, o host capturou só o `ffplay` (nível 0,538), o convidado recebeu 199.200 amostras de áudio e o espectro medido no vídeo recebido deu 440 Hz em −31,5 dB contra 1000 Hz em −85,4 dB. Os testes de 440 Hz × 1000 Hz tocam som de verdade nos alto-falantes (use volume baixo). O teste com Discord real e o de microfones/amigos reais continuam dependendo de agendamento com o Flavio; o caminho "sem suporte" (aviso honesto, sem cair para áudio do sistema) foi validado numa execução anterior com o helper antigo.
2. **Android foi testado no emulador oficial, não em aparelho físico.** O emulador (AVD pixel_5, Android 16/API 36, x86_64, WebView 133) exigiu o driver de aceleração oficial AEHD v2.2 da Google, instalado com aprovação de administrador do usuário (serviço `aehd` em execução; o pacote `extras;google;Android_Emulator_Hypervisor_Driver` não está mais no repositório do SDK, então usei o zip oficial da release v2.2 do repositório google/android-emulator-hypervisor-driver). O teste de interoperabilidade real com o PC passou 9/9. Testes em aparelho físico (câmera/QR, seletor de fotos nativo, teclado real) continuam recomendados. O Android segue espectador: não transmite tela, não captura áudio por app, não usa microfone/voz e não envia arquivos grandes. Na revisão final, a ponte Android ganhou cópia de código curto/diagnóstico, exportação da conversa em Downloads (MediaStore no Android 10+; pasta do app no Android 8/9) e abertura de PayPal/Releases.
3. **O APK usa chave nova.** A chave original do APK 2.1.1 não estava nos arquivos recebidos. Por isso a instalação por cima da versão antiga será recusada pelo Android: desinstale antes (perde perfil/foto locais). Pacote `com.glupstreamxd.mobile`, agora 2.2.1 (versionCode 6); a 2.2.1 usa a mesma chave de desenvolvimento da 2.2.0 (instalar por cima da 2.2.0 funciona; por cima da 2.1.1 exige desinstalar). A chave nova está em `android-source\signing\debug.keystore` (fora do git); guarde-a.
4. **Protocolo 4 não conversa com 2.1.1 antigo.** Todos os participantes (PC e Android) precisam desta entrega.
5. **Lista literal T01–T18 da instrução original não foi recuperável.** A grade de prints foi reconstruída com os nomes usados nos testes (T01–T18, M01–M09). T02–T07 aparecem agrupados nas capturas de tela inicial `T01-T07-*`. Os prints "antes" cobrem os estados que existiam na 2.1.1 original (13 arquivos); os demais estados são novos ou não existiam antes.
6. **Instalador Windows sem assinatura comercial** (como antes). O SmartScreen pode avisar.
7. **Nada foi publicado** e o release do GitHub não foi substituído. A consulta de atualização do app agora compara com `2.2.1` (o release público continua 2.1.1; o app não vai oferecer atualização).
8. **Seletor nativo de tema não foi aberto por clique** nos testes: o valor foi trocado por `selectOption`/evento `change` e conferido pelos tokens computados e prints; o `<select>` em si é o nativo do Chromium/WebView.

## 4. Arquivos gerados

- `dist\GlupStreamXD-2.2.1-x64-Setup.exe` (113.786.304 bytes, SHA-256 `5C6EC97A575A8E6109FB166FE09DE6ECAC9203F8BA8387123A685ABBC3FD2B9F`)
- `android\GlupStreamXD-Android-2.2.1.apk` (252.069 bytes, SHA-256 `5E463ED8202B409F164337833B39EF5884975D206C21E1F357605E3EF8146AB9`)
- `native\audio-helper.exe` (225.792 bytes, SHA-256 `EC24655483A2376F978325B2706A766685A398205FD6356157CF751C94B18024`; inalterado nesta revisão)
- `renderer\vendor\qrcode.min.js` (biblioteca MIT `qrcode-generator` 2.0.4; licença em `renderer\vendor\qrcode.LICENSE.txt`)
- `tests\foreground.cjs`, `tests\android-interop.cjs` e `tests\voice.cjs` (testes novos; `test:voice` no `package.json`)
- `relatorios\prints\antes` (13 PNGs), `relatorios\prints\depois` (61 PNGs), `relatorios\prints\novos` (15 PNGs), `relatorios\prints\android-2.2.1` (11 PNGs)
- `relatorios\provas\` (logs dos testes acima)
- Artefatos da entrega anterior 2.1.1 continuam em `dist\GlupStreamXD-2.1.1-x64-Setup.exe` e `android\GlupStreamXD-Android-2.1.1.apk`.
- Commits locais: `b584de5` (base 2.1.1), `40ab941` (F1–F5/C1/paleta), `63123fb` (relatório 2.1.1), `1aeee09` (revisão 2.2.0: áudio por aplicativo, voz e testes) e o commit local desta revisão 2.2.1. Sem push.

## 5. Como repetir os testes

```powershell
cd trabalho\GlupStreamXD-2.1.1
npm.cmd test                 # unitários (15)
npm.cmd run test:e2e         # 2 instâncias Electron ocultas (22 passos)
npm.cmd run test:voice       # 2 instâncias Electron ocultas com microfone falso e --mute-audio (6 passos, sem som)
node tests\foreground.cjs    # 2 janelas visíveis (10 passos + capturas em relatorios\prints\novos)
npm.cmd run test:prints      # prints depois (61)
npm.cmd run build            # instalador em dist\
```

Android real (emulador oficial ligado, app aberto e `adb` em `%LOCALAPPDATA%\Android\Sdk\platform-tools`):

```powershell
adb install -r android\GlupStreamXD-Android-2.2.1.apk
adb shell am start -n com.glupstreamxd.mobile/.MainActivity
node tests\android-interop.cjs
```

Prints "antes": `$env:GLUP_ANTES_DIR='<cópia extraída do app.asar 2.1.1 com a janela oculta em teste>'; node tests\prints-antes.cjs`.
