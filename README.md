# Contabilis — Gestão do Departamento Pessoal

Aplicação web multiusuário que substitui as planilhas do Departamento Pessoal
(cadastro de clientes e sua ficha operacional), eliminando o conflito de
edição concorrente e dando busca, estrutura e proteção às credenciais sensíveis.

Baseado em [`analise-requisitos-dp.md`](./analise-requisitos-dp.md).

## Arquitetura

Monorepo (workspaces npm) com **backend** e **frontend** separados, comunicando-se
por uma API REST em `/api`.

```
contabilis/
├── backend/    API REST  — Node + TypeScript + Express + PostgreSQL
│               Query builder tipado: Kysely | Migrations: runner próprio
├── frontend/   SPA       — React + TypeScript + Vite + Material UI (MUI)
├── api/        Ponto de entrada da API como função serverless no Vercel
├── vercel.json Configuração do deploy (app + API no mesmo domínio)
└── docker-compose.yml    PostgreSQL 16 para desenvolvimento
```

Em produção o app e a API vivem **no mesmo domínio**, então o frontend chama
`/api` em caminho relativo. Em desenvolvimento o Vite faz proxy de `/api` para o
backend local — o comportamento é o mesmo nos dois ambientes e não há CORS.

Em produção: **https://contabilis.vercel.app** — Vercel (app + API) e Neon
(PostgreSQL). Todo push em `main` faz deploy. Detalhes em
**[DEPLOY.md](./DEPLOY.md)**.

### Decisões de projeto que atendem os requisitos

| Requisito | Como é atendido |
|---|---|
| RNF-01 Concorrência sem bloqueio | Locking **otimista** por coluna `version`; edição em registro desatualizado retorna `409 Conflict` em vez de sobrescrever. |
| RNF-02 Segurança de credenciais | Senhas de portais são cifradas com **AES-256-GCM** em repouso e só retornam descriptografadas por endpoint dedicado de "revelar". |
| RNF-03 Busca | Busca textual por nome, CNPJ e código + filtros por situação, responsável e regime. |
| RNF-07 Dado em banco | PostgreSQL — sem arquivo compartilhado. |
| Autenticação | Usuários na tabela `usuarios` com senha em **bcrypt** (12 rounds); JWT de 8h; login limitado a 10 tentativas por 15 min; usuário desativado perde o acesso na hora, mesmo com token válido. |
| Segredos | `JWT_SECRET` e `CREDENTIALS_ENCRYPTION_KEY` são **obrigatórios em produção** — a API se recusa a subir com os valores de exemplo do repositório. |
| Convenção coletiva | Registrada como texto livre na ficha do cliente (nome da convenção, situação e recolhimento de contribuição), sem cadastro separado. |

## Instalação automática no Windows (do zero, sem Node/Docker)

Para colocar tudo de pé numa máquina Windows **sem nenhum pré-requisito**
(sem Node, sem Docker, sem Git), use o instalador `setup-windows.ps1`. Ele
instala Git, Node.js e PostgreSQL (nativo), clona este repositório, cria o
banco, sobe o backend e o frontend e registra o alias `http://contabilis.local`.

**Opção 1 — uma linha (PowerShell como Administrador):**

```powershell
irm https://raw.githubusercontent.com/Hanno-Tech/contabilis/main/setup-windows.ps1 | iex
```

**Opção 2 — baixar e executar:** baixe `setup-windows.bat` e `setup-windows.ps1`
para a mesma pasta e dê um duplo-clique em `setup-windows.bat`.

Ao final, o app abre sozinho em **http://contabilis.local**. O script é
idempotente — pode rodar de novo a qualquer momento. Parâmetros (pasta de
destino, portas, alias, senhas) podem ser passados ao `.ps1`; veja o cabeçalho
do arquivo.

> O alias `contabilis.local` é uma entrada `127.0.0.1` adicionada ao arquivo
> `hosts` do Windows. O frontend é servido na porta 80 para que a URL fique
> limpa (`http://contabilis.local`, sem `:porta`).

### Desinstalar

Para desfazer tudo o que o instalador fez, rode **`uninstall-windows.bat`**
(duplo-clique). Ele encerra o app, remove o alias do `hosts`, apaga o banco e o
usuário `contabilis` e remove a pasta do projeto. Por segurança ele **pergunta**
antes de desinstalar Node, Git e PostgreSQL (que podem ser usados por outros
projetos). Para remover **tudo** sem perguntar:

```powershell
powershell -ExecutionPolicy Bypass -File uninstall-windows.ps1 -All -Force
```

Para remover só o app e manter os programas: adicione `-KeepPackages`.

## Pré-requisitos (instalação manual)

- Node.js 20+ (testado com 24)
- Docker + Docker Compose

## Subir o ambiente

```bash
# 1. Dependências — um install na raiz cobre backend e frontend (workspaces)
npm install

# 2. Configuração
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env

# 3. Banco de dados
docker compose up -d
npm run db:migrate            # cria as tabelas
npm run arquivos:preparar     # cria o bucket local do Imposto de Renda
npm run seed                  # dados das planilhas de exemplo (opcional)
npm run seed:usuarios         # cria os usuários — veja "Acesso e usuários"
npm run admin:promover -- <usuario>   # define o primeiro administrador

# 4. Aplicação (em dois terminais)
npm run dev:api               # API em http://localhost:3333
npm run dev:app               # app em http://contabilis.local (porta 80)
```

> Por padrão o Vite serve na **porta 80** para o alias `http://contabilis.local`
> funcionar sem `:porta`. Em desenvolvimento avulso (sem alias / sem admin),
> rode em outra porta: `FRONTEND_PORT=5173 npm run dev:app` →
> `http://localhost:5173`.

Cada workspace também roda sozinho (`cd backend && npm run dev`), mas o
`npm install` precisa ser feito na raiz.

## Acesso e usuários

Os usuários ficam na tabela `usuarios` do banco, com a senha guardada apenas
como hash bcrypt. **Não há tela de cadastro de usuários** — quem tem acesso é
definido por um arquivo e aplicado com um script:

```bash
cd backend
cp usuarios.example.json usuarios.json   # edite com as pessoas reais
npm run seed:usuarios                    # cria/atualiza; imprime as senhas geradas
```

O `usuarios.json` **não vai para o git**. Cada entrada aceita
`username`, `nome`, `email`, `senha` (opcional) e `ativo` (opcional):

- sem `senha`, um usuário novo recebe uma senha forte aleatória, exibida **uma
  única vez** no terminal — repasse e peça a troca no primeiro acesso;
- rodar de novo é seguro: atualiza quem já existe e cria só o que falta, sem
  mexer nas senhas já definidas nem na situação, quando `ativo` é omitido;
- usuário novo começa **sem acesso a nenhum módulo** — veja abaixo.

Outras formas de informar a lista: `--file <caminho>` ou a variável de ambiente
`USUARIOS_SEED` (JSON), usada no deploy. Flags: `--resetar-senhas` regera a senha
de todos da lista; `--desativar-ausentes` marca `ativo = false` em quem está no
banco mas não na lista.

Para **revogar um acesso**, marque a pessoa como `"ativo": false` e rode o
script de novo: o efeito é imediato, inclusive para sessões já abertas.
Desativar preserva o histórico de quem cadastrou o quê — por isso não se apaga
o registro. Cada pessoa troca a própria senha pelo ícone de cadeado no rodapé
do menu lateral.

### Permissões e administradores

Em **Usuários e permissões** (no menu, só para administradores) define-se, por
pessoa e por módulo, quem pode **ver**, **editar** (inclui criar e importar) e
**excluir**. Administradores acessam tudo e são os únicos que mudam acessos.

- O primeiro administrador é criado por comando:
  `npm run admin:promover -- <usuario>`. Mantenha ao menos dois.
- `npm run seed:permissoes` libera tudo para todos os usuários. Serve de ponto de
  partida; depois de restringir alguém na tela, não rode de novo, porque ele
  desfaz as restrições.
- A mudança vale já na próxima ação da pessoa, sem precisar sair e entrar.
- O último administrador ativo não pode ser rebaixado nem desativado, nem pelo
  `seed:usuarios`.
- Exportar para Excel faz parte de ver. Um relatório exige também ver o módulo
  de onde saem os dados.
- Toda mudança de acesso fica no histórico da pessoa, na mesma tela. Revelar uma
  senha grava quem abriu e quando na tabela `acessos_senha` (nunca o valor).

Para criar um módulo: acrescente-o em
`backend/src/modules/permissoes/catalogo.ts` e em
`frontend/src/lib/permissoes.ts`, declare a permissão em cada rota com os
middlewares de `backend/src/middleware/permissao.ts` e proteja a tela em
`App.tsx`. Os testes reprovam rota sem permissão e listas diferentes.

## Testes

Exigem um PostgreSQL **desta máquina**; cada arquivo cria e apaga o próprio
banco, sem tocar no de desenvolvimento:

```bash
docker run -d --rm --name contabilis-teste --tmpfs /var/lib/postgresql/data \
  -e POSTGRES_PASSWORD=teste -p 127.0.0.1:55432:5432 postgres:16-alpine
TEST_DATABASE_URL=postgresql://postgres:teste@127.0.0.1:55432/postgres npm test
```

## Carga da carteira de clientes

Os clientes vêm da planilha do setor (`FRPes-001 Visão Geral (Setor Pessoal)`),
importada por script. A planilha **não é versionada** — traz senhas de portais
em texto puro.

```bash
cd backend
npm run import:clientes -- --file "../FRPes-001 ... .xlsx" --dry-run   # só relata
npm run import:clientes -- --file "../FRPes-001 ... .xlsx"             # grava
```

Rode sempre o `--dry-run` antes: ele produz o mesmo relatório da importação
real sem tocar no banco.

O importador **limpa a tabela de clientes e recarrega** tudo da planilha. Como
as demais tabelas apontam para `clientes` com `ON DELETE CASCADE`, ocorrências,
pendências e eventos futuros cairiam junto — por isso o script se recusa a rodar
quando existem esses registros, e só prossegue com `--force`.

Decisões de mapeamento (combinadas com o setor):

| Situação na planilha | O que o importador faz |
|---|---|
| Linha sem `CÓDIGO DA EMPRESA` válido (em branco ou `xx`) | Não importa; lista no relatório para cadastro manual |
| Código repetido | Vale a última linha; o relatório aponta quais foram |
| Texto em coluna de data (`Sem Procuração`, `Não se aplica`, `EXPIRADA`) | Grava vazio; o relatório conta cada valor descartado |
| `SALÁRIO DE CONTRIBUIÇÃO` textual (`Um salário mínimo vigente`) | Não importa — a coluna é numérica no banco; relatado |
| `SENHA` / `USUÁRIO` preenchidos | Vão para o cofre de credenciais, cifrados (AES-256-GCM) |

> O cabeçalho é conferido antes de qualquer gravação: se a planilha mudar de
> formato, o script aborta apontando a coluna divergente em vez de importar
> dado trocado.

### Complementar dados sem recarregar tudo

Quando chega uma planilha só com *algumas* colunas para completar a ficha, use o
atualizador em vez do importador. Ele casa os registros pelo código e
**sobrepõe apenas as colunas presentes na planilha** — nenhum outro campo é
tocado, e clientes que não aparecem na planilha ficam como estão.

```bash
cd backend
npm run atualiza:clientes -- --file "../planilha.xlsx" --dry-run   # relatório
npm run atualiza:clientes -- --file "../planilha.xlsx" \
  --exceto D --backup backups/antes.json                           # aplica
```

O `--dry-run` mostra, coluna a coluna, quantos valores mudariam, quantos já
estão iguais e exemplos de *antes → depois* — vale sempre rodar antes.

| Flag | Efeito |
|---|---|
| `--colunas D,E,F` | importa somente essas colunas |
| `--exceto D` | importa todas menos essas |
| `--backup <arquivo>` | grava o estado anterior dos campos afetados, para desfazer |
| `--limpar-em-branco` | célula vazia apaga o valor (padrão: célula vazia preserva) |

Célula vazia **preserva** o que já está no banco — o objetivo é completar, não
zerar. O `version` de cada registro alterado é incrementado, então quem estiver
com a ficha aberta recebe `409 Conflict` em vez de sobrescrever a carga sem
perceber.

### O que a ficha exige de cada cliente

A regra fica em **`backend/src/modules/clientes/ficha.rules.ts`** — fonte única,
servida em `GET /api/clientes/estrutura-ficha`. O formulário a consome para
decidir que quadros mostrar e o dashboard usa a mesma definição para calcular a
completude, então os dois nunca discordam sobre o que é exigível.

Um campo só é cobrado quando as três condições valem:

1. **o quadro aparece para o tipo daquele cliente** — Contribuinte Individual
   não é cobrado por "possui folha", que nem existe na tela dele;
2. **é obrigatório de fato** — texto livre e campos sem fonte de dados são
   marcados como opcionais;
3. **a dependência está satisfeita** — "operadora do plano" só é exigida de quem
   concede plano; "código da rotina" só de quem usa rotina automática; a data de
   vencimento só quando a situação diz que existe uma.

Resultado prático: a exigência caiu de 40 campos para todo mundo a **8 campos**
(contribuintes) até **37** (empresa normal), e o painel de fichas incompletas
passou de 505 para ~150 clientes — virou lista de trabalho em vez de ruído.

### Situação × data

Procurações e laudo de SST guardam **duas** informações: a data de vencimento
(coluna `date`, que alimenta os alertas) e uma **situação** ao lado
(`Data informada` / `Sem procuração` / `Não se aplica` / `Desobrigada` /
`Não possui Laudo`). Sem a segunda, "o cliente não tem procuração" ficava
indistinguível de "ninguém cadastrou ainda", e ~300 clientes jamais sairiam da
lista de incompletos. No formulário, o campo de data só aparece quando a
situação é `Data informada`.

Para recuperar essas situações do texto original de uma planilha:

```bash
cd backend
npm run backfill:situacoes -- --file "../planilha.xlsx" --dry-run
npm run backfill:situacoes -- --file "../planilha.xlsx"
```

O script acha as colunas pelo título, traduz o texto ("Sem Procuração" →
`Sem procuração`) e **só grava onde a situação está vazia** — nunca sobrescreve
o que a equipe já preencheu, e nunca mexe nas datas.

### Campos que as planilhas não cobrem

A carga inicial (`import:clientes`) deixou 16 campos da ficha vazios, por não
existirem como coluna na planilha de origem. A planilha de complemento
(`atualiza:clientes`) preencheu boa parte deles — particularidades do cliente,
INSS retido na nota, encargos recolhidos pelo escritório, responsável pelo
fechamento, código da rotina automática e termo de ciência SST.

Continuam sem fonte. Todos estão marcados como **opcionais** em `ficha.rules.ts`,
justamente por não haver de onde preenchê-los — a equipe completa aos poucos, e
o painel de incompletos não os cobra:

- `prazo_contrato_experiencia`, `lancamentos_fixos`, `cargos_insalubres_perigosos`
- `data_meta_entrega_folha`, `observacoes_folha`
- `inss_tipo_segurado`, `inss_opcao_recolhimento`, `inss_salario_contribuicao`

Duas colunas ficaram órfãs e **não aparecem mais no formulário**:
`venc_procuracao_det` e `venc_procuracao_fgts`, separadas, nunca receberam dado
— a planilha do setor trata DET e FGTS Digital como uma procuração só, que é o
que a tela agora mostra (`venc_procuracao_det_fgts`). O campo `envio_observacoes`
saiu da tela junto com o item 6 das observações do setor.

## Estrutura da API

| Método | Rota | Descrição |
|---|---|---|
| POST | `/api/auth/login` | Autentica e devolve um JWT (limitado a 10 tentativas / 15 min) |
| GET | `/api/auth/me` | Usuário da sessão e o que ele pode fazer |
| POST | `/api/auth/trocar-senha` | Troca a própria senha (exige a senha atual) |
| GET | `/api/dashboard` | Métricas da tela inicial (KPIs, vencimentos, composição, atividade) |
| GET | `/api/clientes` | Lista com `?q=`, `?situacao=`, `?responsavel=`, `?regime=` |
| GET | `/api/clientes/opcoes` | Só id, código e nome, para os seletores de cliente |
| GET | `/api/clientes/estrutura-ficha` | Quadros, campos e regras de obrigatoriedade da ficha |
| POST | `/api/clientes` | Cria cliente |
| GET | `/api/clientes/:id` | Ficha completa |
| PUT | `/api/clientes/:id` | Atualiza (exige `version`) |
| GET | `/api/clientes/:id/credenciais` | Revela credenciais descriptografadas |
| GET | `/api/ocorrencias` | Ocorrências por cliente (CRUD, filtros) |
| GET/POST/PUT/DELETE | `/api/pendencias` | Pendências (data do cadastro automática, quem cadastrou/soluciona, situação) |
| GET/POST/PUT/DELETE | `/api/eventos-futuros` | Eventos futuros a lançar (cliente, competência, colaborador, situação) |
| GET | `/api/relatorios` | Catálogo dos relatórios disponíveis |
| GET | `/api/relatorios/:key` | Dados de um relatório (`{ titulo, colunas, linhas }`) |
| GET | `/api/alteracoes` | Trilha de auditoria com filtros (`?setor=`, `?entidade=`, `?q=`, `?entidade_id=`) |
| GET | `/api/contabil/clientes` | Carteira com a ficha contábil (`?q=`, `?responsavel=`, `?prioridade=`, `?grupo=`, `?regime=`, `?situacao=`) |
| GET/PUT | `/api/contabil/clientes/:id` | Ficha contábil do cliente (PUT exige `version`) |
| GET/POST/PUT/DELETE | `/api/imoveis` | Controle de imóveis dos clientes |
| GET | `/api/admin/usuarios` | Usuários e o acesso de cada um (só administradores, como tudo em `/api/admin`) |
| PUT | `/api/admin/usuarios/:id/acesso` | Administrador + matriz de permissões (exige `version`) |

Ocorrências, pendências, eventos futuros, senhas do setor, relatórios e
alterações aceitam `?setor=pessoal|contabil` na listagem (sem o parâmetro, vale
`pessoal`), e o POST recebe `setor` no corpo.

Sem permissão a resposta é **403**; 401 significa sessão ausente ou expirada.

## Tela inicial (dashboard)

A rota `/` abre a **Dashboards**: KPIs da carteira, **alertas de vencimento**
(procurações RFB/DET-FGTS/e-Consignado e laudos SST —
vencidos + próximos 30/60/90 dias), **composição da carteira** (gráficos por
responsável, regime e situação, via Recharts) e um resumo da
**atividade recente** da equipe. Tudo derivado dos dados já existentes,
servido por `GET /api/dashboard`. Inclui ainda **empresas com dados incompletos**
(clique na linha vai direto completar o cadastro) e **eventos futuros a lançar**
cuja competência está próxima ou já chegou.

## Submenus do Setor Pessoal

Além de Informações Gerais e Ocorrências, o Setor Pessoal reúne:

- **Pendências** — serviços que surgem durante o período da folha. Cada pendência
  grava automaticamente a data do dia do cadastro, quem cadastrou, quem vai
  solucionar e a situação (Aberta · Desconsiderada · Resolvida).
- **Eventos futuros** — lançamentos programados (ex.: alteração de salário no fim
  do ano): cliente, competência de lançamento, colaborador, quem lançou e a
  situação (A lançar · Lançado · Cancelado). Aparecem no dashboard quando a
  competência se aproxima.
- **Relatórios** — 7 relatórios (fechamento da folha, clientes por situação,
  procurações vencidas, campos não preenchidos, clientes por regime, pendências
  em aberto e eventos a lançar), cada um com **exportação para Excel (.xlsx)**.

## Setor contábil

Menu próprio, com as mesmas telas do Setor Pessoal — **Ocorrências,
Pendências, Eventos futuros, Senhas do setor, Relatórios e Alterações** — e dois
módulos específicos:

- **Informações Gerais** — ficha contábil do cliente, espelho da planilha
  "Informações Gerais": dados da empresa (grupo empresarial, ramo, responsável,
  prioridade, NBC TG…), informações tributárias (IRPJ/CSLL, benefício fiscal) e
  os critérios contábeis por grupo do balanço (ativo circulante, não
  circulante, passivo, patrimônio líquido). Código, nome, CNPJ, tipo, situação
  e regime **não são duplicados**: vêm do cadastro geral (menu "Clientes").
  Fica na tabela `cliente_contabil` (1:1 com `clientes`).
- **Controle de imóveis** — planilha FRSoc-019: descrição do imóvel, processo
  de integralização, dados para o IPTU, informações contábeis e situação, com
  número de ordem sequencial por cliente. Tabela `imoveis`.

Os registros compartilhados (ocorrências, pendências, eventos, senhas) levam
uma coluna `setor`; cada setor só vê os seus. Na trilha de alterações, edições
do cadastro geral do cliente ficam com `setor` nulo e aparecem nos dois.

Regras que vieram da planilha:

- "Qual benefício possui?" só abre com "Sim" no benefício fiscal; com "Não",
  grava "Não" automaticamente.
- As perguntas de estoque só aparecem para quem possui estoque; a margem de
  valor agregado, para quem não envia o CMV/CPV. "Tipos de estoque" aceita
  vários valores.
- O quadro "Processo de integralização" do imóvel fica sempre visível, como na
  planilha; a lista mostra o andamento ("3 de 6 etapas") dos imóveis recebidos
  por integralização ou que já tenham alguma etapa marcada.

Listas suspensas do setor ficam em `frontend/src/lib/contabil-campos.ts`; as
colunas, os rótulos da auditoria e os relatórios saem de
`backend/src/modules/contabil/contabil.campos.ts`.

Relatórios contábeis: informações gerais (colunas da planilha), clientes por
responsável, controle de imóveis (colunas da FRSoc-019), integralizações em
andamento, clientes por regime, pendências em aberto e eventos a lançar.

## Setor de Imposto de Renda

Organiza o que está em volta da declaração (documentos, etapas, cobrança,
honorários e acompanhamento). O preenchimento e a entrega continuam no programa
da Receita.

- **Declarações**: quadro por etapa. Cada declaração tem checklist com
  conferência, resultado, quotas do imposto, honorários, situação na Receita e
  histórico. Há retificadora, encerramento sem entrega e lixeira.
- **Alertas**: intimações, atrasos, quotas, autorizações vencendo, cobranças e
  declarações paradas, de todos os exercícios.
- **Contribuintes**: pessoa física em tabela própria (`irpf_contribuintes`), com
  família, empresas da carteira e autorizações de acesso. **Não há campo para
  senha gov.br**, de propósito.
- **Painel, Relatórios e Alterações**: números do exercício, planilhas em Excel
  e o que foi feito, sempre dentro do que cada um pode ver.
- **Configurações**: prazos por exercício, etapas do quadro, modelo de checklist,
  Pix, avisos e termo do cliente. Sem prazo cadastrado, nada é dado como atrasado.
- **Página do cliente** (`/cliente`): ele envia documentos, responde o que não
  tem, aprova a entrega, vê recibo e guias e paga por Pix. Entra pelo link **mais**
  um código enviado ao e-mail cadastrado. É outra sessão: a da equipe não vale lá,
  nem a dela aqui.

**Arquivos.** O conteúdo vai do navegador direto para o armazenamento (Cloudflare
R2; no seu computador, o serviço `arquivos` do docker-compose), por um endereço
assinado que vale para um envio só. A API confere tamanho, tipo real e, se houver,
antivírus antes de liberar. Abrir exige permissão e grava quem abriu
(`irpf_acessos`). Aceita PDF e fotos, até 25 MB.

**E-mails.** Saem por SMTP. No seu computador ficam na caixa de teste, em
http://localhost:8025, e não chegam a ninguém. As variáveis estão no
`backend/.env.example`.

Os módulos nascem fechados: só administradores acessam até liberarem em
Usuários e permissões. "Declarações (as próprias)" vale para aquelas em que a
pessoa é responsável; "Declarações dos colegas" estende cada ação às demais. A
API fica em `/api/irpf` e as regras de alcance em
`backend/src/modules/irpf/irpf.alcance.ts`.

O histórico deste setor é próprio (`irpf_historico`) e diz só o que mudou, sem
CPF nem valores. Ele não aparece na trilha geral, abaixo.

## Trilha de alterações (auditoria)

Toda criação e edição de **clientes**, **ocorrências**, **pendências** e
**eventos futuros** é registrada na tabela
`alteracoes`: quem fez, quando, e a lista campo-a-campo do que mudou (de → para).
Senhas de portais nunca são gravadas em claro — registra-se apenas que as
credenciais foram atualizadas. A aba **Alterações** no frontend exibe esse
histórico com busca e filtro por tipo de registro, limitado aos módulos que a
pessoa pode ver.

Veja `backend/README.md` e `frontend/README.md` para detalhes de cada camada.
