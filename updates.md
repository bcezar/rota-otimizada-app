# Rota Otimizada — App mobile: status atual

Última atualização: 2026-11-19

## Onde paramos

As funcionalidades principais da aba **Navegação** foram aceitas pelo usuário.
A única prioridade imediata em aberto é corrigir a visualização dos cards na
tela **Ajustar ordem**; o usuário confirmou que os demais itens imediatos estão
ok.

## Telas e abas

| Aba / tela | Estado |
|---|---|
| **Navegação** | Mapa com localização atual, polyline da rota e pins numerados; painel com três níveis (15%, 50% e nível chamado 96%, com altura visual de 90%), arrastável pelo puxador com transição animada. O título e o resumo da rota permanecem visíveis também no nível 96%. No nível compacto mostra a parada ativa/próxima com ações; nos demais, lista rolável. Inclui camadas padrão/satélite/híbrida, ponto azul da localização quando permitido e controle para centralizar. Menu inclui reiniciar, inverter, ajustar ordem, cancelar e exportar a rota em CSV/PDF com os detalhes das paradas. Implementado em 2026-11-01; validar visualmente e conferir os arquivos exportados no simulador/aparelho. |
| **Endereços** | Livro de endereços completo (lista em cards, busca com autocomplete, detalhe com nome do local, notas, cliente, tags). Visitante mantém dados locais; usuários autenticados sincronizam com o backend e acessam a lista em outros dispositivos. Exclusões usam tombstones para sincronização offline. |
| **Otimizar** | Tela principal de montagem de rota: Ponto de Partida, Destino Final, Adicionar parada, lista de paradas em cards com contador e botão Otimizar. Um ícone de edição abre o detalhe com o endereço editável enquanto a rota está sendo montada; após otimizar, a edição reaparece ao entrar explicitamente em “Editar rota”. |
| **Importar** | Importação CSV/XLS com preview e template. Validado. |
| **Conta** | Perfil, plano, detalhes da assinatura Pro, upgrade (Asaas PIX/cartão/cupom), atualização automática do status Pro ao retornar ao app e aviso enquanto a confirmação do pagamento chega — validado no fluxo QA em 2026-10-30 —, preferências sincronizadas com o backend, FAQ, fale conosco, sobre, fluxo de exclusão e sair. |
| Fluxo de adicionar parada | Busca por texto, ditado por voz em `pt-BR`, Mapa, Lote, Lista de endereços (com switch), Importar. Ditado implementado; falta validar o reconhecimento nos aparelhos. |
| Detalhe da parada | Mesmas seções do endereço salvo (nome, notas, cliente, tags), aplicadas à parada da rota. Validado. |
| Resultado | Lista ordenada, visitada/pulada, Google Maps, compartilhar e copiar. A exportação para arquivo CSV/PDF fica no menu de opções da rota e inclui notas, nome do local, cliente, contatos e tags. |
| Login | Magic link/código por e-mail, acesso de revisão com senha e login nativo Google no Android. O OAuth Android foi implementado no app e no backend, aguardando configurar o ID OAuth Web no ambiente do app e validar em um Development Build. Login Google no iOS fica para quando houver cliente OAuth e esquema reverso iOS. |

## Decisões importantes

- **Dev workflow atual:** app testado no **Expo Go** (iOS Simulator). Expo Go
  não valida por completo callbacks de deep link com scheme estável nem splash
  nativo; usar development/preview build para esses fluxos e assets.
- **Backend local** (`../rota-otimizada`): rodar com
  `.venv/bin/uvicorn app.main:app --reload --port 8000`. O `.env` local aponta
  para o banco Turso de produção.
- **Dados locais vs. backend:**
  - Preferências: sincronizadas com o backend (`GET`/`PUT /api/v1/users/preferences`).
  - Lista de paradas: AsyncStorage.
  - Livro de endereços: backend por conta autenticada e cache local para uso offline.
- **Ordem da tab Navegação:** mapa, polyline, pins, painel da rota e modo de
  acompanhamento implementados; confirmar o fluxo no simulador antes de marcar
  como validado.
- **Acesso sem conta:** visitante tem até 5 otimizações bem-sucedidas por dia,
  com janela UTC. Regra aplicada no app, backend e site. A cota usa um ID
  anônimo persistido por instalação/navegador e é contada no backend (Turso;
  fallback em memória). Conta gratuita não tem cota diária e mantém limite de
  5 paradas por rota; Pro permite 50. Apagar os dados do app/navegador ou
  reinstalar gera outro ID anônimo.
- **Livro de endereços:** CRUD por usuário no backend e sincronização do app
  implementados. Primeiro login mescla o cache local com a lista da conta por
  ID; vence a versão com `updatedAt` mais recente. Endereços repetidos não são
  deduplicados. O app mantém cache offline e sincroniza tombstones de exclusão.
- **Rotas salvas:** integração móvel com os endpoints existentes do backend.
  Salvar pelo menu da rota, listar/excluir na tela Rotas salvas e reutilizar uma
  rota recalculando o trajeto. Inclui metadados das paradas. A tabela existente
  `saved_routes` é reutilizada; validar o fluxo no simulador.

## Pendências

**Publicação Google Play — acesso para revisão:**
- A faixa de teste interno está ativa. A declaração **Detalhes do login / App access**
  precisa ser respondida como **Sim**, pois áreas da conta e recursos Pro exigem
  autenticação ou acesso pago. O modo visitante não dá acesso completo.
- Para revisar o app, o Google exige instruções em inglês e acesso reutilizável
  a todas as áreas restritas, inclusive Pro, sem exigir que a equipe crie conta,
  use conta pessoal, faça compra ou dependa de teste gratuito.
- O login atual usa link/código enviado por e-mail; o código expira, portanto esse
  fluxo não serve como credencial permanente de revisão. A declaração pode ficar
  pendente enquanto seguimos com o teste interno; não declarar que todas as áreas
  estão abertas nem enviar credenciais pessoais.
- **Próxima decisão:** projetar um acesso de revisão dedicado e seguro, com
  entitlement Pro de demonstração sem cobrança. Login e senha convencionais são
  uma possibilidade, mas não uma exigência em si: o requisito é acesso estável,
  reutilizável e completo. Evitar enfraquecer o login normal ou adicionar um
  bypass genérico de autenticação.

**Login Google nativo:**
- O app Android recebe um ID token pelo Credential Manager e o envia ao backend;
  o backend valida assinatura, expiração, emissor, audiência e e-mail verificado
  antes de criar/vincular a conta e emitir a sessão própria.
- O backend usa o `GOOGLE_CLIENT_ID` Web já existente como audiência. O app precisa
  receber o mesmo ID público como `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` nos ambientes
  locais e EAS. Nenhum `client_secret` é usado no app.
- A configuração Android (OAuth client com package name e SHA-1) já foi feita no
  Google Cloud. Gerar um novo Development Build para incluir `react-native-nitro-google-signin`.
- Login Google no iOS ainda não está habilitado; exige cliente OAuth iOS e, para
  publicação na App Store, avaliar também a exigência de Sign in with Apple.

**Prioridade imediata:**
1. Validar no emulador a correção de layout da tela **Ajustar ordem**. O
   contêiner externo da lista agora recebe o espaço flexível, mantendo os botões
   no rodapé; falta confirmar que os cards não ficam cortados.
2. Validar a tela de detalhes do **Plano Pro** no app: status, valor, forma de
   pagamento, próxima cobrança, cancelamento com aviso e motivos opcionais.
   O backend grava os motivos após o cancelamento e a tabela é criada
   automaticamente na inicialização; a tela precisa ser conferida com dados
   reais de uma assinatura.
3. Validar no simulador/aparelho o cabeçalho persistente no painel 96%, edição
   de endereço antes/depois de otimizar, exportação CSV/PDF, ponto azul e camadas
   de mapa.
4. **Distância por parada:** app e backend agora apresentam a distância de
   chegada no cartão. ID 1 usa origem→ID 1 quando a origem existe e fica sem
   valor quando a rota começa diretamente no ID 1; os IDs seguintes usam o
   trecho da parada anterior até a atual. Se houver destino final, o último
   cartão mostra última parada→destino; sem destino, mostra parada anterior→última.
   Validar com rotas com/sem origem e com/sem destino.

**Para depois:**
- **Excluir conta — implementado com reembolso; revisão jurídica pendente:**
  app e web mostram o valor estimado, enviam link de confirmação ao e-mail e
  cancelam renovações antes de remover a conta. Dentro de 7 dias da contratação
  online, solicitam reembolso integral quando aplicável; depois desse prazo,
  calculam o valor proporcional ao tempo pago restante. A remoção aguarda a
  confirmação do estorno assíncrono do Asaas; estados de erro mantêm a conta e
  permitem nova tentativa. O fluxo remove dados de rotas/endereço/sessões e
  anonimiza feedback, contato e identificadores de cupom. O FAQ do app e do site
  foi atualizado. O fluxo fica desativado por padrão (`ACCOUNT_DELETION_ENABLED=false`)
  para impedir exclusões acidentais enquanto o backend local usa o Turso de
  produção; ativar apenas em ambiente isolado de teste. **Pendente:** revisar a regra para renovações, retenção legal
  de dados de cobrança e texto final com os insumos jurídicos do usuário; ajustar
  o FAQ e os termos após essa análise.
- **Splash e ícone — implementados:** símbolo de rota baseado na referência,
  ícone claro de 1024×1024, camadas foreground/monochrome para Android,
  favicon e splash nativo com fundo claro pelo plugin `expo-splash-screen`.
  Validar a aparência final em builds instaladas de iOS e Android; Expo Go não
  reproduz o splash nativo do app.
- **Tema claro/escuro — futuro:** incluir nas Configurações uma escolha entre
  tema claro e escuro. Aplicar a escolha globalmente ao app; persistir localmente
  para visitantes e sincronizar com as preferências do backend para contas
  autenticadas. Considerar mapas, status bar, modais e demais superfícies para
  manter contraste e legibilidade nos dois temas.

**Adiadas:**
- Notificações push e Live Activities: plano futuro.
- Biometria para acesso: boa possibilidade futura, ainda sem plano definido.
- i18n/idiomas: fora do escopo por enquanto.
- Modo offline.

## Problemas conhecidos

- **Mapa lento no simulador** ao carregar tiles. Foi aceito como custo do
  simulador (também observado no seletor). As telas Navegação e Mapa para
  adicionar parada agora montam o mapa imediatamente na região padrão e
  centralizam na localização assim que ela chega; no seletor, se o usuário
  começar a mover o mapa, a localização não rouba o foco. Ainda falta validar
  visualmente no simulador.
  No iOS, o app usa o MapKit/Apple Maps padrão; a chave Google da web/backend
  não está configurada como chave do SDK nativo de mapas no app.
- **Dependências:** `npm install` costuma exigir `--legacy-peer-deps` por
  conflito de peer entre `react-dom` e `react` (SDK 57). Ao instalar pacotes
  Expo, usar `npx expo install` e, se falhar, o workaround acima.
- **expo-file-system:** no SDK 57, as APIs antigas estão em
  `expo-file-system/legacy`. Usar esse import.

## Como rodar

```bash
# Terminal 1 — backend
cd ../rota-otimizada && .venv/bin/uvicorn app.main:app --reload --port 8000

# Terminal 2 — app
cd rota-otimizada-app && npx expo start --ios
```

Em desenvolvimento, use `http://127.0.0.1:8000` como base local da API. O
cliente mantém esse endereço no iOS Simulator e troca automaticamente para
`10.0.2.2` no Android Emulator. Em aparelhos físicos, configure o IP local do
Mac e inicie o backend com `--host 0.0.0.0`.
