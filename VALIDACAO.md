# Validação — GlupStreamXD 2.2.1 (revisão da 2.2.0: F1–F5, C1, paleta e melhorias)

Executada em Windows 10 22H2 (build 19045) x64, Electron 44.4.5, PeerJS 1.5.5, broker público PeerJS; testes ocultos com `GLUP_TEST=1` e perfil temporário, testes em primeiro plano com janelas visíveis e teste real do APK 2.2.1 no **Android Emulator oficial (Android 16 / API 36, x86_64, WebView 133)**.

## Automatizada

- `npm test` — **15/15** testes unitários passaram (protocolo 4, código curto `#NNNN` + bloqueio de tentativas, sessão/aprovação, resposta/reação validadas sem forjar remetente, Pix CRC, estatísticas).
- `npm run test:e2e` — **22/22** passos passaram: "Como funciona" na primeira abertura; perfil opcional com foto 128×128 (~815 bytes); sala com código curto e aprovação do host; chat nos dois sentidos; **QR Code do convite** (imagem data URL de 208 px com `glupstreamxd://glup-NNNN`); **10 temas** aplicando tokens e salvando a escolha; **resposta com citação**; **reações 💜 adicionar/remover** sincronizadas; **exportar conversa** e **copiar diagnóstico sem senha/segredo/chat**; F1 validando o caminho suportado (`probe` → `supported: true`, 48 kHz/2 canais, aviso de "não suportado" oculto e lista de apps visível — ou o aviso honesto se o Windows não suportar) e sem usar áudio do sistema; transmissão do host e do convidado (P2P direto), host parando transmissão alheia sem derrubar a sala, foco/volume/mudo por bloco; F4 envio em fluxo de 18 MB com SHA-256, cancelamento apagando parcial (arquivo de 96 MB), queda forçada em 64 MB com retomada de 0,3 MB e SHA-256 válido, recusa sem gravar, envio no sentido inverso.
- `npm run test:voice` (`tests\voice.cjs`, duas instâncias Electron ocultas com microfone falso e `--mute-audio` — sem som nos alto-falantes) — **6/6** passos (prova em `relatorios\provas\voz.txt`): sala conectada; host entra na voz primeiro e o convidado depois (host com `<audio hidden muted autoplay>` conectado ao DOM, 72.480 amostras decodificadas, RMS 0,0949 no WebAudio; convidado com energia 0,2956 e elemento de áudio tocando); convidado sai e o host fecha a chamada e remove a âncora; convidado volta e os dois continuam se ouvindo (host RMS 0,0943; convidado energia 0,3612); convidado entra primeiro (host fora da voz) e host entra depois (host ouve o convidado com RMS 0,0905 e o convidado ouve o host com energia 0,3809); nenhum erro de página.
- Áudio por aplicativo (provas locais com `native\audio-helper.exe` corrigido, Windows 10 19045): `probe` → `{"supported":true,"sampleRate":48000,"channels":2,"bits":32,"float":true}`; `watch` listou os apps com sessão de áudio e medidor (Discord, ffplay etc.); `capture --pid` de dois `ffplay` ao mesmo tempo provou o isolamento (processo do tom de 440 Hz só teve 440 Hz; processo do tom de 1000 Hz só teve 1000 Hz; 0 nos demais bins); na transmissão entre duas instâncias Electron, o host capturou só o `ffplay` (nível 0,538), o convidado recebeu 199.200 amostras de áudio e o espectro medido no vídeo recebido deu 440 Hz em −31,5 dB contra 1000 Hz em −85,4 dB (ruído). Ver `relatorios\provas\audio-aplicativo.txt`.
- `node tests\foreground.cjs` (janelas visíveis, primeiro plano) — **10/10** passos: duas janelas reais, QR Code, seletor com 10 temas, aprovação do convidado, resposta citada + reação 💜, 9 temas fotografados, exportação/diagnóstico sem segredos, QR no layout de celular 390×844, sem erros de página. Capturas em `relatorios\prints\novos` (15 PNGs).
- `node tests\android-interop.cjs` (emulador oficial + PC em primeiro plano) — **9/9** passos: APK 2.2.1 aberto no Android 16 com "Como funciona" e versão 2.2.1; host PC cria sala `#NNNN` e mostra o QR; Android entra pelo código curto e o PC recebe o pedido com nome; conectam P2P; chat nos dois sentidos com resposta citada e reação 💜; **ponte nativa copia código curto/convite/diagnóstico** (e recusa texto acima de 8000 caracteres), botão "Copiar diagnóstico" confirma e **exportar conversa grava `.txt` em `/sdcard/Download`** com as mensagens da sessão; 10 temas disponíveis no APK (Roxo & Creme aplicado); PC transmite tela e o Android recebe vídeo ao vivo (track video; 320×180 nesta revisão, 480×270 na rodada anterior — a resolução se ajusta à banda); Android sai e o PC continua na sala; nenhum erro de página no PC. Capturas em `relatorios\prints\android-2.2.1` (11 PNGs: A01/A02 reaproveitados da revisão anterior, sem texto de versão visível; A03–A08 e H01–H03 novos). O teste passou a esperar 700 ms após o app carregar (o diálogo de boas-vindas abre 350 ms depois do init) para não pular o preenchimento do nome "Android Emulador".
- `npm run build` — instalador NSIS gerado em `dist\GlupStreamXD-2.2.1-x64-Setup.exe` (113.786.304 bytes, SHA-256 `5C6EC97A575A8E6109FB166FE09DE6ECAC9203F8BA8387123A685ABBC3FD2B9F`); `win-unpacked` e instalação silenciosa em pasta temporária testados ocultos (abre versão 2.2.1, mostra "Como funciona", traz `audio-helper.exe` e o APK 2.2.1 em `resources` com o mesmo SHA-256 — helper `EC246554…18024`, APK `5E463ED8…46AB9` —, cores `#441C5A`/`#FBE3C1`); desinstalação removeu a pasta.
- APK 2.2.1: `aapt2` confirma `com.glupstreamxd.mobile`, versionCode 6, versionName 2.2.1, minSdk 26, targetSdk 36; `apksigner verify` confirma v2/v3 com chave de desenvolvimento (mesmo certificado SHA-256 `38dc5b59…82af0b`); 252.069 bytes, SHA-256 `5E463ED8202B409F164337833B39EF5884975D206C21E1F357605E3EF8146AB9` (assets web `index.html`, `updates.js`, `audio.js`, `stats.js` e `voice.js` iguais aos do renderer/android-source). Chave original do 2.1.1 não estava nos arquivos recebidos; instalar por cima do APK 2.1.1 exige desinstalar antes. A revisão 2.2.1 carrega as correções de áudio por aplicativo e voz da revisão 2.2.0.
- Prints: 61 telas "depois" em `relatorios\prints\depois` e 13 "antes" em `relatorios\prints\antes`, 15 de melhorias em `relatorios\prints\novos` e 11 do emulador Android em `relatorios\prints\android-2.2.1`. Nesta revisão o `tests\prints.cjs` passou a usar o screenshot da página (CDP) quando há `<dialog>` modal aberto: o `capturePage()` da janela oculta omitia a camada superior dos diálogos abertos no meio da sessão (por isso T15/T16/T17/T18 não mostravam o diálogo); agora T15 mostra o diálogo "Áudio do aplicativo" com a lista de apps (ou o estado vazio) e os prints de 820×600 com zoom 125/150% ficam na resolução CSS da página.

## Limitações

- Nesta máquina (Windows 10 19045) o loopback por processo WASAPI **funciona** depois da correção do helper: `probe` → `supported: true`, captura isolada provada com 440 Hz × 1000 Hz e transmissão PC→PC recebida com 440 Hz e não 1000 Hz. Continuam pendentes: teste com Discord real, troca de app durante transmissão ao vivo, microfones/amigos reais e um Windows 11 físico (agendamento com o Flavio). O caminho "sem suporte" também foi testado (aviso honesto e transmissão sem áudio do PC) numa execução anterior com o helper antigo.
- Android testado no emulador oficial (AVD pixel_5, Android 16/API 36, x86_64, WebView 133) com o APK 2.2.1 e interoperabilidade real com o PC 2.2.1; **não** em aparelho físico. A aceleração exigiu instalar o driver oficial AEHD v2.2 da Google (serviço `aehd` ativo) com aprovação de administrador do usuário.
- O protocolo 4 não conversa com a versão 2.1.1 anterior.
- Instalador sem assinatura comercial. Nada foi publicado.

Detalhes, hashes e evidências em `relatorios\RELATORIO-FINAL.md` e `relatorios\provas\`.

---

# Correção 2.0.1 - figurinhas sem desconexão

Atualize o Windows do anfitrião e todos os participantes, incluindo o APK. O anfitrião recusa clientes antigos com canal JSON e mostra uma mensagem de atualização. No PC, Ajuda → Salvar APK Android exporta o APK atualizado.

O PeerJS rejeitava mensagens JSON a partir de 16.300 bytes. Uma foto convertida em figurinha podia ultrapassar esse limite, e o tratamento de erro encerrava as conexões. A versão 2.0.1 usa transporte binário com fragmentação automática, também para listas de perfis com fotos. Erros de tamanho e congestionamento de envio não derrubam a sala.

Validação: o defeito foi reproduzido na versão anterior com uma figurinha de 24.348 bytes. Após a correção, o teste local com um anfitrião Electron e dez espectadores Chromium recebeu a imagem nos dois sentidos, manteve vídeo e chat e transmitiu uma lista de perfis de 20.212 bytes. Os IDs das conexões de dados e vídeo permaneceram iguais, sem eventos de queda/reconexão durante o teste. Os 17 testes unitários passaram.

Para repetir: no projeto Windows, execute npm run test:stickers. Requer Chrome, Electron e acesso ao servidor de sinalização PeerJS. Esse teste usa os arquivos web do projeto Android irmão.

Não foi possível testar a nova versão em aparelho Android físico nesta sessão; a validação de grupo usa Chromium com a interface móvel e os mesmos arquivos do APK. O teste local não garante desempenho em qualquer rede ou computador.

---

## Histórico da versão 2.0

# Validação — GlupStreamXD 2.0

Executada em Windows x64 com Electron 44.4.5, PeerJS 1.5.5, Chrome/Chromium e o broker público PeerJS.

## Automatizada

11 testes unitários passaram: convites, limite de 10 espectadores, recusa do 11º, encaminhamento com identidade atribuída pelo host, saída/reconexão isolada, limites de imagens, recusa de protocolo antigo, eventos de sessões antigas, timeout de 10 segundos, CRC Pix, reconexões sucessivas de sinalização e contadores WebRTC (alguns cenários estão agrupados no mesmo teste).

O teste `npm run test:desktop` abriu 1 host Electron e 10 contextos Chromium com layout Android:

- 10 espectadores + host conectados simultaneamente; 11º espectador recusado.
- Nome persistiu após recarregar a interface. Foto foi reduzida e distribuída aos participantes.
- Chat entre espectadores e host, texto HTML tratado como texto, figurinhas prontas e importação de PNG: passaram.
- Captura real da janela GlupStreamXD recebida pelos 10 espectadores.
- 10 PeerConnections de mídia e 10 de dados no host.
- Meta total configurada de 12 Mb/s; limite de vídeo aplicado a cada emissor: 956.000 b/s. Qualidade automática escolheu 480p/24 FPS para esse orçamento e quantidade.
- Contadores e 20 linhas no painel de estatísticas; 551.122 bytes enviados e 101.049 recebidos no instante do primeiro relatório. São dados transitórios do teste, não benchmark de desempenho.
- Reconexão de um espectador recuperou o vídeo sem derrubar os outros. Saída de outro reduziu a sala para 9 espectadores.
- Parada de transmissão, mudo/fullscreen web, área de entrada em viewport de teclado e saída global: passaram.
- Nenhum erro JavaScript no teste integrado.

## Pacotes

- APK 2.0 compilado, alinhado e assinatura v2/v3 verificada. Mesmo pacote e chave de desenvolvimento do APK anterior.
- Instalador Windows gerado com APK embarcado.
- Executável empacotado abriu. Botão Salvar APK exportou arquivo idêntico ao APK gerado.
- Pix copiado integralmente. Botão LivePix validado com navegador externo interceptado no teste: URL exata solicitada, sem pagamento.
- Arquivos dentro do ASAR e assets do APK comparados com o código-fonte.

## Limites

O teste de 10 espectadores ocorreu no mesmo computador/rede, com captura predominantemente estática. Não é comprovação de qualidade sustentada em 10 celulares reais, de 60 FPS/1440p nem de funcionamento entre 10 redes diferentes. NAT, TURN público, banda e hardware precisam ser considerados.

Não havia Android físico conectado. A execução do contêiner Android, seletor de fotos nativo, retorno do segundo plano e áudio audível devem ser verificados no aparelho. Os testes de mudo/fullscreen verificaram a interface Chromium. O usuário confirmou funcionamento da versão 1.0 no celular; isso não substitui o teste da versão 2.0.

O instalador foi gerado e seu conteúdo executado, sem instalação/desinstalação automática no sistema do usuário. A versão Windows não tem assinatura digital comercial; o Android usa assinatura de desenvolvimento.

## Pacotes 2.0.1

- APK compilado com versionCode 3, assinatura v2/v3 válida e mesmo certificado SHA-256 da versão 2.0.0.
- Scripts corrigidos e HTML conferidos dentro do APK e do ASAR Windows.
- Executável Windows empacotado aberto em perfil de teste: exportação do APK idêntica ao arquivo original; Pix e destino LivePix conferidos.

