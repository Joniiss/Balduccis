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

Para editar produtos em uma interface gráfica, abra `tools/catalog-editor/index.html` diretamente no Google Chrome ou Microsoft Edge. Não é necessário iniciar um servidor nem instalar dependências; a interface também funciona no Linux.
O editor acompanha automaticamente a preferência de tema claro ou escuro do sistema operacional. Use o botão de lua/sol no cabeçalho para alternar manualmente; essa escolha vale até recarregar a página, quando o editor volta a acompanhar o sistema.

1. Abra `tools/catalog-editor/index.html` no navegador.
2. Selecione **Abrir pasta do site** e escolha a cópia local do repositório que contém `index.html`, `data/` e `assets/`.
3. Autorize o navegador a ler e gravar nessa pasta.
4. O editor procura os arquivos `data/catalogo-*.json` e mostra os catálogos encontrados em abas. Escolha uma aba e um produto; use a busca para encontrar produtos ou fotos, ou envie uma foto do computador. Fotos de produtos vão para `assets/images/Fotos/`.
5. Arraste a alça de três linhas para reordenar produtos; a busca precisa estar limpa. Pelo teclado, foque a alça, pressione Enter ou Espaço, use as setas para mover e pressione Enter/Espaço para concluir ou Escape para cancelar.
6. Clique em **Salvar alterações**. O catálogo atualizado será gravado no JSON correspondente, e a ordem escolhida será refletida no site. Fotos enviadas para avisos vão para `assets/images/`.
7. Revise os arquivos alterados e faça commit normalmente com Git quando estiver pronto.

Produtos existentes podem ser removidos pelo botão **Excluir produto**, que pede confirmação. A foto só é apagada da pasta `Fotos/` quando nenhum outro catálogo ou página pública do site a utiliza; imagens compartilhadas permanecem na biblioteca.

É necessário escolher a pasta raiz do site uma vez por sessão: por segurança, o navegador não permite que uma página aberta localmente descubra ou altere arquivos irmãos sem autorização. Depois dessa autorização, não é necessário localizar pastas ou arquivos de catálogo individualmente. O editor trabalha apenas na pasta selecionada; não publica alterações nem envia dados pela rede. Seus arquivos-fonte estão em `tools/catalog-editor/`, fora da lista de publicação do `.cpanel.yml`. A interface depende da API de acesso a arquivos disponível em versões atuais do Chrome e Edge; outros navegadores podem não permitir a edição direta. A pasta escolhida deve ser uma cópia de trabalho do repositório com permissão de escrita.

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
│   └── catalog-editor/     # Editor visual local, não publicado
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
