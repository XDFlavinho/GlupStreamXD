# Validação — GlupStreamXD 2.2.0 (F1–F5, C1, paleta e melhorias)

Executada em Windows 10 22H2 (build 19045) x64, Electron 44.4.5, PeerJS 1.5.5, broker público PeerJS; testes ocultos com `GLUP_TEST=1` e perfil temporário, testes em primeiro plano com janelas visíveis e teste real do APK 2.2.0 no **Android Emulator oficial (Android 16 / API 36, x86_64, WebView 133)**.

## Automatizada

- `npm test` — **15/15** testes unitários passaram (protocolo 4, código curto `#NNNN` + bloqueio de tentativas, sessão/aprovação, resposta/reação validadas sem forjar remetente, Pix CRC, estatísticas).
- `npm run test:e2e` — **22/22** passos passaram: "Como funciona" na primeira abertura; perfil opcional com foto 128×128 (~815 bytes); sala com código curto e aprovação do host; chat nos dois sentidos; **QR Code do convite** (imagem data URL de 208 px com `glupstreamxd://glup-NNNN`); **10 temas** aplicando tokens e salvando a escolha; **resposta com citação**; **reações 💜 adicionar/remover** sincronizadas; **exportar conversa** e **copiar diagnóstico sem senha/segredo/chat**; F1 avisando que este Windows não suporta captura por processo e sem usar áudio do sistema; transmissão do host e do convidado (P2P direto), host parando transmissão alheia sem derrubar a sala, foco/volume/mudo por bloco; F4 envio em fluxo de 18 MB com SHA-256, cancelamento apagando parcial (arquivo de 96 MB), queda forçada em 64 MB com retomada de 0,3 MB e SHA-256 válido, recusa sem gravar, envio no sentido inverso.
- `node tests\foreground.cjs` (janelas visíveis, primeiro plano) — **10/10** passos: duas janelas reais, QR Code, seletor com 10 temas, aprovação do convidado, resposta citada + reação 💜, 9 temas fotografados, exportação/diagnóstico sem segredos, QR no layout de celular 390×844, sem erros de página. Capturas em `relatorios\prints\novos` (15 PNGs).
- `node tests\android-interop.cjs` (emulador oficial + PC em primeiro plano) — **9/9** passos: APK 2.2.0 aberto no Android 16 com "Como funciona" e versão 2.2.0; host PC cria sala `#NNNN` e mostra o QR; Android entra pelo código curto e o PC recebe o pedido com nome; conectam P2P; chat nos dois sentidos com resposta citada e reação 💜; **ponte nativa copia código curto/convite/diagnóstico** (e recusa texto acima de 8000 caracteres), botão "Copiar diagnóstico" confirma e **exportar conversa grava `.txt` em `/sdcard/Download`** com as mensagens da sessão; 10 temas disponíveis no APK (Roxo & Creme aplicado); PC transmite tela e o Android recebe vídeo 480×270 (track video); Android sai e o PC continua na sala. Capturas em `relatorios\prints\android-2.2.0` (11 PNGs).
- `npm run build` — instalador NSIS gerado em `dist\GlupStreamXD-2.2.0-x64-Setup.exe` (113.785.011 bytes, SHA-256 `3D361763F5EE0F3F233D19BCBF1D35E1E8D0160ACDD5C60934BA0A2C49A581A5`); `win-unpacked` e instalação silenciosa em pasta temporária testados ocultos (abre versão 2.2.0, mostra "Como funciona", traz `audio-helper.exe` e o APK 2.2.0 em `resources` com o mesmo SHA-256, cores `#441C5A`/`#FBE3C1`); desinstalação removeu a pasta.
- APK 2.2.0: `aapt2` confirma `com.glupstreamxd.mobile`, versionCode 5, versionName 2.2.0, minSdk 26, targetSdk 36; `apksigner verify` confirma v2/v3 com chave de desenvolvimento nova (certificado SHA-256 `38dc5b59…82af0b`); 247.973 bytes, SHA-256 `DFE14464B5EADCF429B6AA80A5EFC098A38909D4B5CF0E99D6E1F7DF1F959668`. Chave original não estava nos arquivos recebidos; exige desinstalar a versão anterior. A revisão final corrigiu na ponte Android: copiar código curto/diagnóstico, salvar conversa exportada em Downloads (MediaStore) e abrir PayPal/Releases.
- Prints: 61 telas "depois" em `relatorios\prints\depois` e 13 "antes" em `relatorios\prints\antes`, 15 de melhorias em `relatorios\prints\novos` e 11 do emulador Android em `relatorios\prints\android-2.2.0`.

## Limitações

- Nesta máquina (Windows 10 19045) o loopback por processo WASAPI não existe (`audio-helper.exe probe` → `0x8000000E`). Só o caminho "sem suporte" foi testado; captura real com 440 Hz x 1000 Hz, troca de app durante transmissão e teste com Discord real exigem Windows 11 e agendamento.
- Android testado no emulador oficial (AVD pixel_5, Android 16/API 36, x86_64, WebView 133) com o APK 2.2.0 e interoperabilidade real com o PC 2.2.0; **não** em aparelho físico. A aceleração exigiu instalar o driver oficial AEHD v2.2 da Google (serviço `aehd` ativo) com aprovação de administrador do usuário.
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

