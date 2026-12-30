# Deploy — Vercel + Neon

O sistema sobe como **um único projeto no Vercel**: o app (build estático do
Vite) e a API (Express como função serverless) no mesmo domínio, com o banco
PostgreSQL no **Neon**.

```
https://contabilis.vercel.app/          → frontend/dist (arquivos estáticos)
https://contabilis.vercel.app/api/...   → api/[...path].ts → app Express
                                          └── Neon (PostgreSQL)
```

Como app e API compartilham o domínio, o frontend chama `/api` em caminho
relativo e **não há CORS** — nem em produção, nem em desenvolvimento (o Vite
faz proxy de `/api` para o backend local).

## Como as peças se encaixam

| Arquivo | Papel |
|---|---|
| `package.json` (raiz) | Workspaces npm — um `npm install` cobre backend e frontend, e a função serverless enxerga as dependências do backend. |
| `api/[...path].ts` | Rota catch-all: entrega tudo que chega em `/api/...` ao mesmo `createApp()` usado em desenvolvimento. |
| `vercel.json` | Build do frontend, saída estática, roteamento e cabeçalhos de segurança. |
| `backend/src/db/index.ts` | Pool enxuto (3 conexões por instância) e TLS obrigatório fora de localhost. |

### Duas armadilhas já resolvidas — não desfaça

**1. O rewrite `/api/(.*)` é obrigatório.** O roteamento automático do Vercel
para a pasta `api/` interpreta `[...path]` como um parâmetro comum e gera
`^/api/([^/]+)$` — **um único segmento**. Sem o rewrite explícito, `/api/health`
funciona mas `/api/auth/login` cai num 404 da plataforma, antes de chegar ao
Express. Para conferir a tabela de rotas gerada sem fazer deploy:

```bash
npx vercel build
node -e "console.log(JSON.parse(require('fs').readFileSync('.vercel/output/config.json')).routes)"
```

**2. Não defina `NODE_ENV` como variável de ambiente no Vercel.** O Vercel já
define `NODE_ENV=production` em runtime. Declará-la manualmente faz o
`npm install` do build pular as devDependencies, e o build quebra com exit 127
(`vite`/`tsc` não encontrados). O `installCommand` usa `--include=dev` como
proteção extra.

---

## 1. Banco no Neon

1. Crie um projeto em [neon.tech](https://neon.tech) — região **AWS São Paulo
   (sa-east-1)** para ficar perto dos usuários.
2. Nome do banco: `contabilis`.
3. Na tela de conexão copie **as duas** connection strings:
   - **Pooled** (host termina em `-pooler`) → usada pela aplicação;
   - **Direct** (sem `-pooler`) → usada para rodar migrations.

> Por que duas: cada invocação da função serverless pode abrir seu próprio pool,
> e o pooler do Neon é quem absorve isso. Já as migrations executam DDL, que se
> comporta melhor na conexão direta.

### Rodar as migrations

Da sua máquina, apontando para o Neon (use a connection string **direct**):

```bash
cd backend
DATABASE_URL='postgresql://...neon.tech/contabilis?sslmode=require' npm run db:migrate
```

### Criar os usuários

```bash
cd backend
cp usuarios.example.json usuarios.json     # edite com as pessoas reais
DATABASE_URL='postgresql://...neon.tech/contabilis?sslmode=require' npm run seed:usuarios
```

Anote as senhas geradas — elas aparecem **uma única vez**. Cada pessoa troca a
sua no primeiro acesso, pelo ícone de cadeado no rodapé do menu lateral.

Em seguida defina o administrador, que libera os módulos de cada pessoa pela
tela **Usuários e permissões**:

```bash
DATABASE_URL='postgresql://...neon.tech/contabilis?sslmode=require' npm run admin:promover -- <usuario>
```

> **Não rode `npm run seed`** contra o Neon: ele carrega os dois clientes de
> exemplo das planilhas de demonstração. Os dados reais entram pelo importador
> da planilha, abaixo.

### Importar a carteira de clientes

```bash
cd backend
# 1) sempre simule primeiro — mesmo relatório, sem gravar
DATABASE_URL='postgresql://...neon.tech/contabilis?sslmode=require' \
  npm run import:clientes -- --file "../FRPes-001 ... .xlsx" --dry-run

# 2) importe
DATABASE_URL='postgresql://...neon.tech/contabilis?sslmode=require' \
  npm run import:clientes -- --file "../FRPes-001 ... .xlsx"
```

Leia o relatório final: ele lista as linhas não importadas (sem código válido),
os códigos repetidos e os valores descartados por não caberem no tipo da coluna.
Detalhes do mapeamento no [README](./README.md#carga-da-carteira-de-clientes).

> A planilha contém as senhas dos portais dos clientes em texto puro. Ela é
> ignorada pelo git (`.gitignore`) e não deve ser enviada para o servidor —
> a importação roda da sua máquina, apontando para o Neon.

---

## 2. Segredos de produção

Gere valores próprios — os do `.env.example` estão neste repositório e são
públicos. A API **se recusa a subir** em produção com eles:

```bash
node -e "console.log('JWT_SECRET=' + require('crypto').randomBytes(32).toString('base64'))"
node -e "console.log('CREDENTIALS_ENCRYPTION_KEY=' + require('crypto').randomBytes(32).toString('base64'))"
```

> ⚠️ **A `CREDENTIALS_ENCRYPTION_KEY` é definitiva.** É ela que cifra as senhas
> dos portais dos clientes. Trocá-la depois torna ilegível tudo o que já foi
> gravado. Guarde-a em um cofre de senhas antes de continuar.

---

## 3. Projeto no Vercel

1. **Add New → Project** e importe o repositório do GitHub.
2. **Root Directory**: deixe na raiz (`./`). O `vercel.json` já define build,
   saída e rotas — não altere os campos de build na interface.
3. Em **Environment Variables**, adicione para *Production* (e *Preview*, se for
   usar):

   | Variável | Valor |
   |---|---|
   | `DATABASE_URL` | connection string **pooled** do Neon (`...-pooler...?sslmode=require`) |
   | `JWT_SECRET` | o valor gerado acima |
   | `CREDENTIALS_ENCRYPTION_KEY` | o valor gerado acima |

   São só essas três. Não defina `VITE_API_URL` — vazio faz o app usar `/api` na
   mesma origem, que é o que queremos. `CORS_ORIGIN` é dispensável no deploy
   único. E **não defina `NODE_ENV`** (veja as armadilhas acima).

4. **Deploy**.

O projeto está conectado ao GitHub: todo push em `main` dispara um deploy de
produção. Pelo CLI, o equivalente é `npx vercel deploy --prod`.

### Conferir se subiu

```bash
curl https://contabilis.vercel.app/api/health          # {"status":"ok"}
curl -X POST https://contabilis.vercel.app/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"usuario","password":"senha"}'
```

Se a API responder 500 no primeiro acesso, veja **Logs** no painel do Vercel: a
causa quase sempre é variável de ambiente faltando ou `DATABASE_URL` apontando
para a connection string errada.

---

## 4. Depois do deploy

- **Domínio próprio**: Vercel → Settings → Domains. Não exige mudança no código.
- **Novo usuário / revogar acesso**: edite `backend/usuarios.json` e rode
  `npm run seed:usuarios` com o `DATABASE_URL` do Neon. Marcar `"ativo": false`
  derruba a sessão da pessoa na hora, mesmo com token válido. Usuário novo começa
  sem acesso: um administrador libera os módulos na tela.
- **Backup**: o Neon mantém *point-in-time restore* no plano gratuito, mas só
  das **últimas 6 horas**. Faça dumps com regularidade e antes de cada migration:
  `pg_dump 'postgresql://...neon.tech/contabilis?sslmode=require' > backup.sql`
- **Novas migrations**: rode `npm run db:migrate` contra o Neon **antes** de
  fazer o deploy do código que depende delas.
- **Publicar as permissões** (migration `1700000000019`), nesta ordem: dump do
  banco → `db:migrate` → `admin:promover` para dois administradores → deploy. A
  migration dá a quem já é usuário tudo o que ele tinha, e o código antigo
  continua funcionando com o banco novo. Quem for criado entre a migration e o
  deploy começa sem acesso; libere na tela.

### Imposto de Renda: arquivos, e-mail e página do cliente

Antes de liberar, configure na Vercel (Production) as variáveis do bloco
"Imposto de Renda" do `backend/.env.example`:

1. **Cloudflare R2**: bucket **privado** e uma credencial de leitura e gravação só
   para ele (`R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`,
   `R2_SECRET_ACCESS_KEY`). No CORS do bucket, libere só o endereço do sistema,
   métodos `PUT` e `GET`, cabeçalhos `content-type` e `if-none-match`.
2. **E-mail**: `SMTP_URL` e `EMAIL_REMETENTE`, de um domínio com SPF e DKIM.
3. **`APP_URL`**: o endereço público do sistema, usado no link do cliente.
4. **Antivírus**: `CLAMAV_HOST`. Sem ele, a página do cliente não recebe arquivos.
   `PORTAL_SEM_ANTIVIRUS=true` libera assim mesmo; é para uso local.
5. Revise com o jurídico o termo do cliente (Configurações) antes de usar.

Confira no R2 de verdade um envio, um segundo envio no mesmo endereço (tem de ser
recusado) e o nome do arquivo ao baixar: localmente isso é testado no MinIO.

## Desenvolvimento local continua igual

```bash
npm install            # na raiz — workspaces cobrem backend e frontend
docker compose up -d   # PostgreSQL
npm run db:migrate
npm run dev:api        # API em :3333
npm run dev:app        # app em :80 (ou FRONTEND_PORT=5173)
```
