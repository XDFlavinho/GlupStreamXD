<p align="center">
  <img src="https://raw.githubusercontent.com/XDFlavinho/ofertas-xd-flavio/main/icon-512.png" alt="GlupStreamXD" width="180">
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

Transmita a tela do seu PC para até 10 espectadores, com chat, figurinhas e voz, sem cadastro.

Este projeto foi criado por Flavio, do XD-Flavio e da InfoTec EF. A ideia é simples: resolver problema de verdade, de forma prática, rápida e sem complicação.

## Funcionalidades

- Compartilhamento de tela do PC para até 10 espectadores
- Chat com perfis, figurinhas, GIFs e emojis
- Voz ao vivo e mensagens de áudio
- Envio de arquivos entre os participantes
- Aplicativo Android para assistir
- Sem cadastro e sem servidor dedicado próprio

## Tecnologias usadas

Electron + HTML/CSS/JavaScript puro + PeerJS/WebRTC no Windows; contêiner Java com WebView no Android.

---

## Documentação do projeto

# GlupStreamXD 2.1.1 — Windows e Android

Chat com perfis e figurinhas, compartilhamento de tela para **até 10 espectadores além do host**, ajuda, apoio e estatísticas. Electron + HTML/CSS/JavaScript puro + PeerJS. Sem cadastro ou servidor dedicado próprio.

## Atualizar

Instale `GlupStreamXD-2.0.1-x64-Setup.exe` no Windows. No canto superior direito, abra **Ajuda → Salvar APK Android**. Transfira o APK para o celular e instale-o. Também é possível usar o arquivo Android entregue separadamente.

Use **2.0.1 em todos os participantes**. O protocolo de grupo não é compatível com a versão 1.0. O APK mantém o mesmo identificador e a mesma chave de desenvolvimento da entrega anterior, permitindo atualização sobre ela. A versão Windows continua sem assinatura digital comercial.

## Começar

1. Abra **Perfil** no topo, escolha um nome e uma foto e salve. O perfil fica neste dispositivo e é enviado às pessoas da sala.
2. No PC do host, clique em **Criar Sala** e compartilhe o ID/convite.
3. Cada espectador, no Windows ou Android, usa **Entrar em Sala**. A sala aceita o host e 10 espectadores.
4. Na aba **Transmissão** do host, escolha qualidade/FPS, marque áudio do sistema se desejar, clique em iniciar e escolha a fonte.
5. Os vídeos abrem automaticamente nos espectadores. O Android continua somente como espectador.
6. Todos podem conversar. O botão de carinha abre figurinhas prontas ou importa PNG/JPG/WebP como figurinha.
7. O botão **Participantes** mostra quem está conectado. Sair de um espectador não encerra a sala; sair do host encerra para todos.

Mensagens não são gravadas em disco. O chat mantém até 200 itens em memória, com até 4.000 caracteres por mensagem. Figurinhas importadas são estáticas, têm até 256 px e um limite de tamanho no protocolo. Arquivos originais podem ter até 5 MB. Fotos são reduzidas para até 96 px. Somente o perfil é persistido, usando armazenamento local do Electron/WebView. Alterações de nome/foto refletem nas mensagens novas.

## Ajuda e apoio

O botão **Ajuda** fica no topo e contém tutorial, APK Android embarcado, dicas de qualidade e contribuição opcional. O Pix Copia e Cola informado foi preservado e seu CRC conferido. O botão LivePix abre somente `https://livepix.gg/xdflaviooo` no navegador externo. Nenhuma contribuição é necessária para usar recursos. O app não efetua pagamentos.

Salvar o APK copia o arquivo incluído no instalador para uma pasta escolhida. Não há hospedagem pública nem link de download externo automático. Envie o arquivo salvo por USB ou outro meio de sua preferência. Android 8+ e Android System WebView atualizado são necessários.

## Desempenho e rede

O host faz **uma captura** e envia uma conexão de mídia por espectador. O chat usa topologia em estrela: convidados enviam ao host, que valida a origem e repassa ao grupo. Não há malha de vídeo entre convidados.

Por padrão, o vídeo começa em 720p/30 FPS, com meta de upload total de 12 Mb/s e qualidade automática. O app divide a meta entre os espectadores, reservando 15% para variações e até 64 kb/s de áudio por conexão. Com muitos espectadores e pouca banda por pessoa, reduz resolução para 720p, 480p ou 360p e limita FPS a 24. O limite de bitrate é aplicado aos emissores com `RTCRtpSender.setParameters()`.

Esses valores são metas de payload, não uma garantia ou limite rígido da operadora. Retransmissões e cabeçalhos consomem banda adicional. O WebRTC ainda pode reduzir qualidade conforme a rede. Dez cópias de vídeo exigem upload e processamento: não é possível garantir ausência de travamentos em qualquer PC/conexão. Prefira cabo no host, comece em 720p/30 e escolha uma meta abaixo do upload disponível.

O broker PeerJS público `0.peerjs.com` faz a sinalização. O STUN Google e o TURN OpenRelay mantêm a configuração anterior. TURN e broker gratuitos não têm disponibilidade garantida. O app tenta recuperar a conexão do convidado por 10 segundos; conexões dos demais continuam. O host preserva as conexões já abertas durante uma tentativa de reconexão de sinalização.

## Estatísticas

O botão **Estatísticas** mostra:

- Taxas de envio/recebimento, totais amostrados da sessão, duração, pessoas e gráfico dos últimos 2 minutos.
- Uma linha por conexão de dados ou mídia: taxa, RTT, rota direta/TURN e protocolo, resolução, FPS, perda acumulada, jitter, codec, frames, frames descartados, tempo médio de encode/decode e motivo de limitação.
- Tamanho lógico de chat, perfis e controle em JSON equivalente: diagnóstico, não bytes exatos do transporte binário; não somar ao total WebRTC.

A coleta ocorre a cada 2 segundos, somente nas PeerConnections do aplicativo. Usa bytes do par ICE selecionado e diferenças entre amostras, sem somar novamente os contadores RTP. Totais continuam disponíveis ao sair e reiniciam na próxima sala.

**Escopo exato:** payload WebRTC observado. Exclui sinalização HTTP/WebSocket do broker, abertura do LivePix, cabeçalhos IP/UDP, verificações ICE e tráfego de outros programas. Amostras finais de uma conexão fechada entre coletas podem não ser contabilizadas. Não é um medidor de consumo da operadora nem monitor de rede global do processo. RTT não é a latência ponta a ponta do vídeo. “—” indica campo não disponibilizado pelo navegador. `cpu`, `bandwidth` e `none` vêm do WebRTC.

## Desenvolvimento

Windows 10/11 x64, Node 22.12+ (recomendado 24), npm e internet:

```powershell
npm install
npm start
npm test
npm run test:desktop
npm run build
```

O build gera `dist/GlupStreamXD-2.0.1-x64-Setup.exe` e inclui `android/GlupStreamXD-Android-2.0.1.apk`. Para atualizar o APK embarcado, compile o projeto Android e substitua esse arquivo antes do build do PC. `npm run build:portable` também está disponível.

`renderer/peer.js` contém o protocolo de grupo; `chat.js`, chat e figurinhas; `extras.js`, perfil/ajuda; `stream.js`, captura e distribuição; `stats.js`, métricas; `app.js`, coordenação. Bibliotecas PeerJS e Lucide são locais em `renderer/vendor`. O Android usa uma cópia dos mesmos módulos, com layout adaptável e contêiner Java.

As proteções incluem isolamento de contexto, sandbox, Node desabilitado no renderer, CSP, navegação bloqueada, IPC restrito, validação de imagens/tamanhos, limites de taxa e identidade atribuída pelo host. O ID ainda é o convite: só o compartilhe com quem deve entrar. O host pode ver e encaminhar todas as mensagens da sala.

Veja `VALIDACAO.md` para evidências e limites dos testes.

Referências: [PeerJS](https://peerjs.com/client/api/peer), [WebRTC Statistics](https://www.w3.org/TR/webrtc-stats/), [limites de envio](https://developer.mozilla.org/en-US/docs/Web/API/RTCRtpSender/setParameters).

## Correção de figurinhas

Atualize o anfitrião e todos os participantes para 2.0.1. A transmissão de imagens usa fragmentação automática e não encerra a sala por erro de tamanho. Consulte CORRECOES-2.0.1.md para a validação e limitações.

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
