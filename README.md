# Balduccis

Site estático da padaria Balduccis. O cardápio mostra produtos, preços, descrições, disponibilidade e avisos da semana. O conteúdo dos produtos é mantido em arquivos JSON para facilitar atualizações sem servidor ou banco de dados.

## Executar localmente

Não abra os arquivos HTML diretamente pelo Explorer (`file://`). As páginas carregam catálogos com `fetch`, e as rotas sem `.html` precisam de um servidor HTTP.

No Windows, com Windows PowerShell 5.1 ou PowerShell 7:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\serve.ps1
```

O servidor local usa apenas recursos incluídos no PowerShell, sem instalar dependências. Acesse <http://127.0.0.1:8000/>. Para usar outra porta:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\serve.ps1 -Port 8080
```

O servidor local reproduz as rotas limpas e redireciona endereços antigos com `.html`. Para encerrar, pressione `Ctrl+C` no terminal.

## Editor visual do catálogo

O editor acompanha automaticamente o tema do sistema. Use o botão de lua/sol no cabeçalho para alternar manualmente; a escolha manual vale até recarregar a página.

### Editar neste computador

1. Abra `tools/catalog-editor/index.html` no Google Chrome ou Microsoft Edge.
2. Selecione **Abrir pasta do site**, escolha a cópia local do repositório e autorize o acesso.
3. O editor encontra os catálogos automaticamente. Escolha uma aba e um produto; use as buscas, envie fotos, edite e salve.

### Editar por outro dispositivo da rede local

Inicie o servidor apenas durante a edição. Ele acessa a cópia do repositório onde está instalado, serve o editor, a prévia local do site e os endpoints necessários, e encerra ao fechar o terminal com `Ctrl+C`.

No Windows, abra o PowerShell na pasta do repositório e execute:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\tools\catalog-editor\start-server.ps1
```

No Linux com PowerShell 7 (`pwsh`), execute:

```sh
sh ./tools/catalog-editor/start-server.sh
```

O terminal mostra os endereços da rede local e um código de acesso temporário. No outro dispositivo, conectado à mesma rede confiável, abra um dos endereços, toque em **Conectar ao computador** e informe o código. Não feche o terminal enquanto estiver editando. Se o firewall perguntar, permita o acesso apenas em redes privadas. O servidor não inicia automaticamente e o código muda a cada execução.

Depois de conectar, use **Ver site** para abrir a página correspondente ao catálogo selecionado em outra aba. Salve as alterações antes da prévia; cada abertura lê os arquivos atuais do computador e as abas de prévia no mesmo dispositivo e navegador são atualizadas automaticamente quando um catálogo é salvo.

O modo de rede usa HTTP sem criptografia: use somente em uma rede local confiável, nunca configure encaminhamento de porta para a internet e desligue o servidor ao terminar. O código restringe o acesso, mas não substitui criptografia.

Arraste a alça de três linhas para reordenar produtos; a busca precisa estar limpa. Pelo teclado, foque a alça, pressione Enter ou Espaço, use as setas para mover e pressione Enter/Espaço para concluir ou Escape para cancelar. Fotos de produtos são copiadas para `assets/images/Fotos/`; imagens de avisos vão para `assets/images/`. A exclusão pede confirmação e só remove uma foto quando nenhum catálogo ou arquivo público ainda a referencia.

O editor e o servidor local ficam em `tools/catalog-editor/`, fora da lista de publicação do `.cpanel.yml`. O site publicado continua estático; o servidor de edição é iniciado manualmente e nunca é publicado.

## Páginas

| URL | Conteúdo |
| --- | --- |
| `/` | Página inicial |
| `/tortasDoces` | Tortas doces |
| `/tortasSalgadas` | Tortas salgadas |
| `/kitFesta` | Bolos, salgados e doces |
| `/panificacao` | Panificação |
| `/boloDaSemana` | Aviso do bolo da semana |
| `/promocaoDaSemana` | Promoção da semana |
| `/comoChegar` | Como chegar à padaria |
| `/home` | Página inicial alternativa preservada |

## Organização do repositório

```text
.
├── index.html              # Página inicial servida na raiz
├── pages/                  # Demais páginas HTML
├── data/                   # Catálogos e avisos em JSON
├── assets/
│   ├── css/                # Estilos
│   ├── js/                 # Navegação e renderização dos catálogos
│   └── images/             # Imagens do site, incluindo Fotos/
├── tools/
│   └── catalog-editor/     # Editor visual e servidor local, não publicados
│       ├── server.ps1      # API local temporária para edição pela rede
│       ├── start-server.ps1
│       └── start-server.sh
├── scripts/
│   └── serve.ps1           # Servidor HTTP local para Windows
├── archive/                # Arquivos-fonte que não são publicados
├── .htaccess               # Rotas limpas e redirecionamentos no Apache
├── .cpanel.yml             # Publicação no cPanel
└── agents.md               # Regras para futuras alterações
```

## Atualizar produtos

Edite o arquivo JSON correspondente em `data/`:

- `catalogo-tortas-doces.json`
- `catalogo-tortas-salgadas.json`
- `catalogo-kit-festa.json`
- `catalogo-panificacao.json`
- `catalogo-bolo-semana.json`
- `catalogo-promocao-semana.json`

Cada produto precisa de `id`, `title`, `image`, `available` e `visible`. Os dois estados são independentes:

- `"visible": false`: mantém o produto nos dados, mas não o mostra no site.
- `"available": false`: mostra o produto com o selo de indisponível sobre a foto.

Campos opcionais incluem `description`, `price`, `previousPrice`, `details`, `notes` e `variants`. Variantes guardam tamanhos, quantidades e preços diferentes. Os textos devem ser texto simples, não HTML.

Exemplo:

```json
{
  "id": "bolo-de-chocolate",
  "title": "Bolo de Chocolate",
  "image": "/assets/images/Fotos/Brownie.png",
  "available": true,
  "visible": true,
  "description": ["Descrição do produto."],
  "price": "R$ 50,00"
}
```

Coloque novas imagens em `assets/images/` e atualize o campo `image` com o caminho a partir da raiz do site. Preserve maiúsculas, minúsculas e acentos do nome do arquivo, pois a hospedagem pode diferenciar letras maiúsculas e minúsculas.

## Publicação

O site continua estático: não há backend, banco de dados ou dependências de runtime. O `.cpanel.yml` publica `index.html`, `pages/`, `data/`, `assets/` e `.htaccess`; a pasta `archive/` não é publicada.

As rotas sem extensão dependem do Apache com `mod_rewrite` habilitado e permissão para regras em `.htaccess`. Os endereços antigos com `.html` são redirecionados às novas rotas.

## Validação antes de publicar

1. Execute o servidor local conforme as instruções acima.
2. Abra as páginas do cardápio e confira títulos, preços, variantes, imagens, disponibilidade e avisos.
3. Teste em largura móvel e desktop, navegação entre páginas e redirecionamentos antigos.
4. Confirme que os caminhos das imagens e JSON correspondem exatamente aos nomes e diretórios.
5. Após publicar, confirme as rotas no cPanel; o servidor local não substitui a validação do Apache em produção.

As regras de design, preservação de conteúdo e Conventional Commits estão em [`agents.md`](./agents.md).
