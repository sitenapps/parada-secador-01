# Parada Secador 01 · Painel de andamento

Página estática (GitHub Pages) que mostra o andamento de uma parada de manutenção: avanço por especialidade, Curva S previsto × realizado, frentes em andamento e atividades por equipamento.

**Este repositório não contém dados.** A página busca os números em um App da Web do Google Apps Script, que lê a planilha e só responde mediante código de acesso.

## Arquivos
- `index.html`, `style.css`, `app.js`: a página.
- `config.js`: endereço do App da Web (`/exec`).
- `apps-script/Code.gs`: script que lê a planilha e devolve o JSON.

## Ligar os dados
1. Crie um projeto em https://script.new e cole o conteúdo de `apps-script/Code.gs`, preenchendo `PLANILHA_ID`.
2. Preencha `CODIGO_HASH` com o SHA-256 do código de acesso (em maiúsculas) e execute `configurar` para autorizar.
3. Implantar > Nova implantação > App da Web. Executar como **Eu**, acesso **Qualquer pessoa**. Copie a URL `/exec`.
4. Coloque a URL em `config.js`.

Para trocar o código, atualize `CODIGO_HASH` e publique uma nova versão da implantação.
