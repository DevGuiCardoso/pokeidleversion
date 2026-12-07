# 🎮 Poké-Idle RPG

RPG browser **Idle / Auto-Battler 2D** em pixel art, inspirado em Poketibia e jogos idle de navegador.
**Zero sprites externos no projeto** — tudo é carregado da PokeAPI em runtime ou gerado proceduralmente via Canvas.

## 🚀 Como rodar

**Opção 1 (mais simples):** dê duplo clique em `index.html`.
Os scripts são clássicos (sem ES modules) e os sprites vêm de CDN com CORS liberado, então funciona direto do disco.

**Opção 2 (servidor local, recomendado):**

```bash
# Python
python -m http.server 8080
# ou Node
npx serve .
```

Depois abra `http://localhost:8080`.

## 🕹️ O que o jogo tem

| Sistema | Detalhes |
|---|---|
| **Autenticação** | Login/registro multi-perfil, hash simulado, escolha de inicial (Bulbasaur/Charmander/Squirtle), batalha demo animada ao fundo |
| **Mundo** | 4 regiões (Kanto, Johto, Hoenn, Sinnoh) com desbloqueio por nível de conta (1 / 150 / 500 / 1000) |
| **Mapa interativo** | Mapa visual procedural + pins com sprites, cadeado e tooltip "Requer Nível X", filtros por tipo/nome, visão Mapa/Lista |
| **Combate** | Turnos automáticos, tabela de efetividade de tipos, críticos, STAB, dash físico, screen-shake e hit-flash |
| **Captura** | Animação completa: arremesso parabólico → abertura com flash → absorção → 3 balanços → confete/fumaça. Corpos enfraquecidos ficam no chão com timer |
| **Loot** | Pokémon selvagens derrotados podem deixar poções e Pokébolas; a chance-base é 20% e pode ser multiplicada pelo evento +Loot |
| **Automações** | Auto-Hunt, Auto-Poção (com limiar de HP configurável) e Auto-Captura VIP com bola configurável e modo somente Shiny |
| **Progressão** | Nível de Pokémon e de conta, evolução com animação, ouro, caixa (box), conquistas |
| **Market** | Venda instantânea por ouro e aba P2P com anúncios entre jogadores, escrow, compra/cancelamento e anonimato |
| **Itens especiais** | Night Ball (10x de dia / 64x à noite), Jardim Ball (100% em shiny), Master Ball (100% em normal), Rare Candy (+1 nível) e Hot Chocolate (shiny +300% por 10 min) |
| **Shop premium** | Compra de itens e decorativos por diamantes; decorativos podem ser equipados e aparecem no perfil |
| **VIP** | Pacotes de 7 dias (5 diamantes), 15 dias (20) e 30 dias (80); VIP libera a captura automática e seu tempo se acumula ao comprar outro pacote |
| **Admin / Eventos** | Conta Admin com entrega de itens a jogadores específicos e controle de eventos globais +XP, +Loot, +Catch e +Shiny |
| **RMT** | Conversão diamantes × reais em 1:1, taxa de 10% para o jogo, cotação prévia e histórico de pedidos |
| **Visual** | Tilesets procedurais por bioma (floresta, vulcão, praia, caverna, deserto...), ciclo dia/noite com iluminação dinâmica, vaga-lumes, brasas, folhas caindo, sprites animados da PokeAPI (GIF decodificado frame a frame via `ImageDecoder`) |
| **Áudio** | Efeitos 8-bit 100% sintetizados com Web Audio API (sem MP3) |
| **Persistência** | Contas/saves em `localStorage` (auto-save 15s), cache de sprites em `IndexedDB` |

## 🧱 Estrutura

```
index.html                  → Estrutura da UI e canvas
style.css                   → Tema RPG retrô (VT323 / Press Start 2P)
src/
  data/pokemonDB.js         → 140 espécies, movimentos, áreas, itens, pacotes VIP, eventos e loot
  engine/SpriteGenerator.js → PokeAPI + recortador + tilesets/treinador/pokéballs procedurais
  engine/ParticleSystem.js  → Ataques elementais, clima, floating text, luzes
  engine/SoundManager.js    → SFX procedurais 8-bit
  engine/GameEngine.js      → Loop, IA, combate, captura, itens especiais, iluminação
  services/P2PMarket.js     → Mercado P2P: escrow, taxas, compra e cancelamento
  ui/MapManager.js          → Mapa mundial interativo
  ui/AuthAndSave.js         → Login, conta Admin, save automático, HUD e modais (Market/Shop/RMT)
tests/
  validate.js               → Integridade dos dados (spawns, evoluções, movimentos)
  smoke.js                  → Simula gameplay headless (11 cenários)
  maptest.js                → Renderiza o mapa mundial e valida continentes/pins
  browser/economy.mjs       → Valida Market, Shop e RMT no Chromium real
  browser/admin.mjs         → Valida Admin, entrega de itens, VIP e eventos no Chromium
  browser/p2p.mjs           → Valida escrow, taxa, compra, cancelamento e anonimato no Chromium
```

## ✅ Testes

```bash
node tests/validate.js   # valida o banco de dados
node tests/smoke.js      # roda o motor de verdade (spawn, batalha, captura,
                         # evolução, mapa, derrota, demo, RAF) sem navegador
node tests/maptest.js    # gera os 4 mapas regionais e valida terra/oceano + pins
node tests/browser/economy.mjs # abre Market/Shop/RMT no Chromium e testa as transações
node tests/browser/admin.mjs   # testa Admin, entrega de itens, VIP e eventos no Chromium
node tests/browser/p2p.mjs     # testa o mercado entre jogadores no Chromium
```

## 🛡 Conta Admin

A conta padrão é criada automaticamente no primeiro carregamento:

- **Usuário:** `Admin`
- **Senha:** `admin123`

O botão **Admin** e o painel só aparecem para essa conta. Em produção, a senha/role devem vir do backend e nunca ser gravados no cliente.

## 🎁 Entrega de itens pelo Admin

No painel Admin, a seção **Entrega de itens** permite:

- Selecionar uma conta de jogador.
- Selecionar qualquer item do catálogo, inclusive os especiais.
- Informar a quantidade e confirmar a entrega.

A entrega é persistida no save do jogador e atualiza ao vivo o inventário quando o destinatário está aberto em outra aba.

## ✨ Itens especiais

- **Night Ball:** multiplicador de captura x10 durante o dia e x64 à noite.
- **Jardim Ball:** garantia de 100% de captura em Pokémon shiny.
- **Master Ball:** garantia de 100% de captura em Pokémon normais; não pode ser comprada nas lojas, mas continua disponível para venda/listing.
- **Rare Candy:** consumível que aumenta em +1 o nível do Pokémon ativo.
- **Hot Chocolate:** consumível que aplica shiny +300% (multiplicador x4) por 10 minutos; o tempo restante aparece no HUD.

## 🤝 Mercado entre jogadores

A aba **Venda entre Jogadores** permite anunciar qualquer quantidade disponível no inventário:

1. Clique no quadrado **Anunciar item**.
2. Escolha um item no inventário, a quantidade e o preço unitário.
3. Selecione **Gold** ou **Diamantes** e, se quiser, marque **Anônimo**.
4. Publique o anúncio.

Os itens ficam em **escrow**, isto é, saem do inventário do vendedor até a venda ou o cancelamento. Anúncios em gold debitam 2% do valor total do vendedor no momento da publicação; anúncios em diamantes não pagam taxa. O cancelamento devolve os itens ao vendedor, mas a taxa de publicação não é reembolsada. A listagem mostra ícone, nome, quantidade, preço e vendedor (`Anônimo` quando anônimo).

> Este mercado é local ao protótipo. Em produção, anúncios, saldos, escrow, taxas e permissões devem ser transacionais no backend.

## 🛠 Ferramentas

- `tools/procedural_art.html` — gerador de arte procedural independente (sprite, terreno,
  tile, nebulosa e cristal) 100% em canvas 2D, com seeds determinísticas, paletas,
  saturação/brilho, variações e exportação PNG. A URL guarda a seed (`#gen=...&seed=...`),
  então dá pra compartilhar links reproduzíveis.
- `tools/region_picker.html` — recorta uma região da imagem gerada.

## 🔌 Conectando um backend real (Node + Express + Supabase)

A persistência de contas está em `AuthAndSave.js`, e o mercado P2P em `services/P2PMarket.js`:

1. Substitua `loadAccounts/persistAccounts` por chamadas `fetch('/api/auth/login')` etc.
2. Troque `hashPass` por verificação server-side (bcrypt/argon2).
3. O formato do save (`getSaveData()` em `GameEngine`) é um JSON único pronto para `POST /api/save`.
4. Mova anúncios, escrow, taxas e transferências P2P para transações server-side.

## 📝 Notas técnicas

- Os GIFs animados da PokeAPI são decodificados com a API `ImageDecoder` (Chromium). Em navegadores sem suporte, cai para o primeiro frame do PNG estático; sem internet, sprites procedurais são gerados por espécie.
- O render usa um buffer interno em baixa resolução escalado com `imageSmoothingEnabled=false` para pixel-perfect.
- Shiny tem ~0,4% de chance por spawn, com aura dourada, estrelas e luz própria.
- O RMT deste protótipo é **simulado**: não há cobrança nem saque real. Em produção, cotação, saldo, taxa e pedidos devem ser calculados e validados no servidor, com gateway de pagamento e KYC/AML.
- Os eventos globais e o mercado P2P são compartilhados por `localStorage` entre contas e abas do mesmo navegador. Em produção, estado, saldos, escrow, permissões Admin e relógios de expiração devem ficar no servidor.
