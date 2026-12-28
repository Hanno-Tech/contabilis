# Deploy em servidor próprio (Windows)

Um único processo Node serve as telas e a API na porta 80; o PostgreSQL fica na
mesma máquina e **não** é exposto na rede.

```
PCs da rede / VPN ──http://servidor──▶ Node (telas + /api) ──▶ PostgreSQL (127.0.0.1)
```

## Antes de começar

1. **`CREDENTIALS_ENCRYPTION_KEY` de produção.** É ela que abre as senhas dos
   portais. No Vercel a variável é do tipo *Secret* e não pode ser lida de volta:
   pegue a cópia guardada no cofre de senhas. Sem a chave certa, o banco migra,
   mas essas senhas ficam ilegíveis.
2. **Connection string direta do Neon** (host sem `-pooler`).
3. Servidor com Windows 10/11 ou Server 2019+, internet, acesso de administrador
   e **IP fixo** (ou reserva no roteador/DHCP).

## 1. Instalar

No servidor, PowerShell **como Administrador**:

```powershell
[Net.ServicePointManager]::SecurityProtocol = 'Tls12'
iwr -UseBasicParsing https://raw.githubusercontent.com/Hanno-Tech/contabilis/deploy/servidor-windows/deploy/windows/instalar.ps1 -OutFile $env:TEMP\instalar.ps1
powershell -ExecutionPolicy Bypass -File $env:TEMP\instalar.ps1
```

Instala Git, Node.js e PostgreSQL 18, clona em `C:\contabilis`, cria o banco,
compila, libera o firewall e registra a inicialização automática com o Windows.
Com VPN em outra faixa de IP, acrescente ao último comando, por exemplo:
`-RedesPermitidas "LocalSubnet,10.8.0.0/24"`.

## 2. Migrar os dados

Combine um horário e peça para ninguém usar o sistema antigo a partir daí (o
que for gravado no Vercel depois do dump não vem junto).

```powershell
powershell -ExecutionPolicy Bypass -File C:\contabilis\deploy\windows\migrar-neon.ps1
```

O script gera o dump, restaura, aplica migrations, confere se a chave abre as
senhas e mostra a contagem por tabela. Os usuários e suas senhas vêm no dump.

## 3. Acesso pelos computadores da rede

- Pelo nome (`http://NOME-DO-SERVIDOR`) ou pelo IP (`http://192.168.x.x`). Nada
  precisa ser instalado nos PCs.
- Nome amigável: crie no DNS do roteador ou do domínio algo como
  `contabilis.empresa.lan` apontando para o IP do servidor. Evite `.local`.
- A rede do servidor precisa estar como **Privada** ou de domínio:
  `Set-NetConnectionProfile -InterfaceAlias "Ethernet" -NetworkCategory Private`

### De fora da empresa (VPN)

Use a VPN que a empresa já tiver (normalmente no roteador/firewall) e informe a
faixa dela em `-RedesPermitidas`. Se não houver, o **Tailscale** instalado no
servidor e nos notebooks resolve sem abrir porta no roteador; nesse caso use
`-RedesPermitidas "LocalSubnet,100.64.0.0/10"`. **Não** publique a porta 80 na
internet.

> O acesso é por HTTP: dentro da rede local o tráfego (inclusive a senha de
> login) não é cifrado. A VPN cifra o trecho de fora. Se a rede interna for
> compartilhada com visitantes, coloque HTTPS antes de usar.

## Dia a dia

Todos os comandos em PowerShell como Administrador.

| Tarefa | Como |
|---|---|
| Atualizar a versão | `powershell -ExecutionPolicy Bypass -File C:\contabilis\deploy\windows\atualizar.ps1` |
| Backup manual | `...\deploy\windows\backup.ps1` |
| Restaurar um backup | `...\deploy\windows\migrar-neon.ps1 -Arquivo C:\contabilis-backups\arquivo.dump` |
| Parar / iniciar | Parar: `Set-ExecutionPolicy -Scope Process Bypass; . C:\contabilis\deploy\windows\comum.ps1; Parar-App` · Iniciar: `Start-ScheduledTask Contabilis` |
| Logs | `C:\contabilis\logs\servidor.log` |
| Criar ou revogar usuários | em `C:\contabilis`: editar `backend\usuarios.json` e `npm run seed:usuarios` |

**Backups:** diários às 19h em `C:\contabilis-backups`, por 30 dias. Eles ficam
no mesmo disco: copie para outro lugar (NAS, outro PC, nuvem), porque o Neon
deixa de ser a rede de segurança. A chave de criptografia não está no dump;
guarde-a no cofre.

**Depois de validar:** desative o projeto no Vercel, para ninguém continuar
gravando no banco antigo, e só apague o Neon depois de alguns dias.
