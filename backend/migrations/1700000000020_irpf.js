/**
 * Setor de Imposto de Renda (IRPF).
 *
 * O contribuinte é pessoa física e fica em tabela própria, com CPF único: não
 * usa `clientes`, que exige código, serve aos outros setores e é apagada por
 * inteiro na carga da planilha. A ligação com a carteira é opcional e guarda
 * cópia do código e do nome, para sobreviver a essa carga.
 *
 * Não existe campo para senha gov.br, de propósito: controla-se a autorização
 * oficial de acesso. Os arquivos (Cloudflare R2) terão migration própria.
 *
 * Os módulos `irpf.*` nascem fechados: só administradores acessam até liberarem
 * em Usuários e permissões.
 */

const NATUREZAS = `('ajuste_anual','espolio_inicial_intermediaria','espolio_final','saida_definitiva')`;

/** @param {MigrationBuilder} pgm */
export async function up(pgm) {
  // ------------------------------------------------ Pessoas, família, autorizações
  pgm.sql(`
    CREATE TABLE irpf_contribuintes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      cpf text NOT NULL CONSTRAINT irpf_contribuintes_cpf_unico UNIQUE CHECK (cpf ~ '^[0-9]{11}$'),
      nome text NOT NULL,
      data_nascimento date,
      email text, telefone text,
      representante_nome text, representante_relacao text, representante_contato text,
      responsavel_padrao_id uuid REFERENCES usuarios(id),
      observacoes text,
      ativo boolean NOT NULL DEFAULT true,
      version integer NOT NULL DEFAULT 1,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
  `);
  pgm.sql(`
    CREATE TABLE irpf_contribuinte_empresas (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      contribuinte_id uuid NOT NULL REFERENCES irpf_contribuintes(id) ON DELETE CASCADE,
      cliente_id uuid REFERENCES clientes(id) ON DELETE SET NULL,
      cliente_codigo integer NOT NULL,
      cliente_nome text NOT NULL,
      relacao text NOT NULL CHECK (relacao IN ('proprio','socio','administrador','outro')),
      UNIQUE (contribuinte_id, cliente_codigo)
    );
  `);
  pgm.sql(`CREATE INDEX idx_irpf_empresas_cliente ON irpf_contribuinte_empresas (cliente_id);`);
  pgm.sql(`
    CREATE TABLE irpf_vinculos (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      contribuinte_id uuid NOT NULL REFERENCES irpf_contribuintes(id) ON DELETE CASCADE,
      parente_id uuid NOT NULL REFERENCES irpf_contribuintes(id) ON DELETE CASCADE,
      parentesco text NOT NULL CHECK (parentesco IN ('conjuge','filho','pai_mae','irmao','outro')),
      CHECK (contribuinte_id <> parente_id)
    );
  `);
  pgm.sql(`CREATE UNIQUE INDEX uq_irpf_vinculo_par ON irpf_vinculos
           (LEAST(contribuinte_id, parente_id), GREATEST(contribuinte_id, parente_id));`);
  pgm.sql(`
    CREATE TABLE irpf_autorizacoes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      contribuinte_id uuid NOT NULL REFERENCES irpf_contribuintes(id) ON DELETE CASCADE,
      mecanismo text NOT NULL CHECK (mecanismo IN ('autorizacao_acesso','meu_imposto_renda','procuracao_rfb')),
      autorizado text NOT NULL CHECK (autorizado IN ('cnpj_escritorio','cpf_profissional')),
      profissional_id uuid REFERENCES usuarios(id),
      situacao text NOT NULL CHECK (situacao IN
        ('a_solicitar','aguardando_aceite','ativa','recusada','expirada','revogada')),
      aceitar_ate date, valida_ate date,
      observacoes text,
      version integer NOT NULL DEFAULT 1,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CHECK (autorizado <> 'cpf_profissional' OR profissional_id IS NOT NULL)
    );
  `);
  pgm.sql(`CREATE INDEX idx_irpf_autorizacoes_contribuinte ON irpf_autorizacoes (contribuinte_id);`);

  // --------------------------------------------------------- Exercícios e colunas
  pgm.sql(`
    CREATE TABLE irpf_exercicios (
      ano smallint PRIMARY KEY CHECK (ano BETWEEN 2000 AND 2200),
      situacao text NOT NULL DEFAULT 'preparacao' CHECK (situacao IN ('preparacao','aberto','encerrado')),
      version integer NOT NULL DEFAULT 1
    );
  `);
  // Sem linha = ainda não há prazo oficial, e portanto nada é dado como atrasado.
  pgm.sql(`
    CREATE TABLE irpf_exercicio_prazos (
      exercicio smallint NOT NULL REFERENCES irpf_exercicios(ano) ON DELETE CASCADE,
      natureza text NOT NULL CHECK (natureza IN ${NATUREZAS}),
      prazo_final date NOT NULL,
      fonte text NOT NULL,
      PRIMARY KEY (exercicio, natureza)
    );
  `);
  pgm.sql(`
    CREATE TABLE irpf_colunas (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      nome text NOT NULL,
      cor text NOT NULL,
      ordem integer NOT NULL UNIQUE,
      transmitida boolean NOT NULL DEFAULT false,
      inicial boolean NOT NULL DEFAULT false,
      final boolean NOT NULL DEFAULT false,
      CHECK (NOT (inicial AND (final OR transmitida))),
      CHECK (NOT final OR transmitida)
    );
  `);
  pgm.sql(`CREATE UNIQUE INDEX uq_irpf_coluna_inicial ON irpf_colunas (inicial) WHERE inicial;`);
  pgm.sql(`CREATE UNIQUE INDEX uq_irpf_coluna_final ON irpf_colunas (final) WHERE final;`);

  // ------------------------------------------------------------------ Declaração
  pgm.sql(`
    CREATE TABLE irpf_declaracoes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      contribuinte_id uuid NOT NULL REFERENCES irpf_contribuintes(id),
      exercicio smallint NOT NULL REFERENCES irpf_exercicios(ano),
      natureza text NOT NULL DEFAULT 'ajuste_anual' CHECK (natureza IN ${NATUREZAS}),
      sequencia smallint NOT NULL DEFAULT 0 CHECK (sequencia >= 0),
      retifica_id uuid,
      original_externa boolean NOT NULL DEFAULT false,
      recibo_anterior text, motivo_retificacao text,
      coluna_id uuid NOT NULL REFERENCES irpf_colunas(id),
      coluna_desde timestamptz NOT NULL DEFAULT now(),
      responsavel_id uuid REFERENCES usuarios(id),
      prioridade text NOT NULL DEFAULT 'media' CHECK (prioridade IN ('baixa','media','alta')),
      complexidade text CHECK (complexidade IN ('simples','intermediaria','complexa')),
      modelo text NOT NULL DEFAULT 'a_definir' CHECK (modelo IN ('a_definir','completa','simplificada')),
      prazo date,
      resultado text CHECK (resultado IN ('restituir','pagar','zerado')),
      resultado_valor numeric(14,2) CHECK (resultado_valor >= 0),
      nota_interna text,
      proxima_cobranca date,
      aprovada_cliente_em date, aprovada_canal text,
      transmitida_em date,
      encerramento text CHECK (encerramento IN
        ('nao_obrigado','desistiu','outro_contador','dependente_em_outra','obito','outro')),
      encerrada_em timestamptz, encerramento_motivo text,
      excluida_em timestamptz, excluida_por uuid REFERENCES usuarios(id),
      version integer NOT NULL DEFAULT 1,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (id, contribuinte_id, exercicio),
      FOREIGN KEY (retifica_id, contribuinte_id, exercicio)
        REFERENCES irpf_declaracoes (id, contribuinte_id, exercicio),
      CHECK (CASE WHEN sequencia = 0 THEN retifica_id IS NULL AND NOT original_externa
                  ELSE (retifica_id IS NOT NULL) <> original_externa END),
      CHECK (sequencia = 0 OR motivo_retificacao IS NOT NULL),
      CHECK ((encerramento IS NULL) = (encerrada_em IS NULL)),
      CHECK (encerramento IS DISTINCT FROM 'outro' OR encerramento_motivo IS NOT NULL),
      CHECK (resultado IS DISTINCT FROM 'zerado' OR COALESCE(resultado_valor, 0) = 0)
    );
  `);
  pgm.sql(`CREATE UNIQUE INDEX uq_irpf_declaracao ON irpf_declaracoes
           (contribuinte_id, exercicio, sequencia) WHERE excluida_em IS NULL;`);
  pgm.sql(`CREATE INDEX idx_irpf_decl_quadro ON irpf_declaracoes (exercicio, coluna_id) WHERE excluida_em IS NULL;`);
  pgm.sql(`CREATE INDEX idx_irpf_decl_resp ON irpf_declaracoes (responsavel_id) WHERE excluida_em IS NULL;`);
  pgm.sql(`
    CREATE TABLE irpf_dependentes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      declaracao_id uuid NOT NULL REFERENCES irpf_declaracoes(id) ON DELETE CASCADE,
      nome text NOT NULL,
      cpf text CHECK (cpf ~ '^[0-9]{11}$'),
      relacao text NOT NULL,
      em_conjunto boolean NOT NULL DEFAULT false
    );
  `);
  pgm.sql(`CREATE INDEX idx_irpf_dependentes_decl ON irpf_dependentes (declaracao_id);`);
  pgm.sql(`CREATE INDEX idx_irpf_dependentes_cpf ON irpf_dependentes (cpf);`);

  // ------------------------------------------------------------------- Checklist
  pgm.sql(`
    CREATE TABLE irpf_checklist_modelo (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      titulo text NOT NULL,
      orientacao text,
      grupo text NOT NULL,
      ordem integer NOT NULL,
      naturezas text[] NOT NULL DEFAULT '{}',
      aplicar_por_padrao boolean NOT NULL DEFAULT true,
      obrigatorio boolean NOT NULL DEFAULT true,
      ativo boolean NOT NULL DEFAULT true,
      version integer NOT NULL DEFAULT 1
    );
  `);
  // Cópia do modelo: mudar o modelo não altera as declarações em curso.
  pgm.sql(`
    CREATE TABLE irpf_checklist_itens (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      declaracao_id uuid NOT NULL REFERENCES irpf_declaracoes(id) ON DELETE CASCADE,
      titulo text NOT NULL, orientacao text, grupo text NOT NULL, ordem integer NOT NULL,
      obrigatorio boolean NOT NULL,
      situacao text NOT NULL DEFAULT 'pendente' CHECK (situacao IN
        ('pendente','recebido','aprovado','recusado','nao_se_aplica','indisponivel')),
      motivo text,
      previsao date,
      dispensa_motivo text,
      conferido_por uuid REFERENCES usuarios(id), conferido_em timestamptz,
      digitado_por uuid REFERENCES usuarios(id), digitado_em timestamptz,
      version integer NOT NULL DEFAULT 1,
      CHECK (situacao NOT IN ('recusado','indisponivel') OR motivo IS NOT NULL)
    );
  `);
  pgm.sql(`CREATE INDEX idx_irpf_itens_decl ON irpf_checklist_itens (declaracao_id);`);

  // ------------------------------------------- Quotas, honorários, Receita, histórico
  pgm.sql(`
    CREATE TABLE irpf_quotas (
      declaracao_id uuid NOT NULL REFERENCES irpf_declaracoes(id) ON DELETE CASCADE,
      numero smallint NOT NULL CHECK (numero >= 1),
      vencimento date NOT NULL,
      valor_base numeric(14,2) NOT NULL CHECK (valor_base > 0),
      forma text NOT NULL CHECK (forma IN ('darf','debito_automatico')),
      situacao text NOT NULL DEFAULT 'a_enviar'
        CHECK (situacao IN ('a_enviar','enviada','paga_informada','cancelada')),
      PRIMARY KEY (declaracao_id, numero)
    );
  `);
  pgm.sql(`
    CREATE TABLE irpf_honorarios (
      declaracao_id uuid PRIMARY KEY REFERENCES irpf_declaracoes(id) ON DELETE CASCADE,
      valor numeric(14,2) NOT NULL CHECK (valor >= 0),
      isento boolean NOT NULL DEFAULT false,
      vencimento date,
      observacao text,
      version integer NOT NULL DEFAULT 1,
      CHECK (isento = (valor = 0))
    );
  `);
  // Recebimento não se apaga: estorna-se.
  pgm.sql(`
    CREATE TABLE irpf_honorario_recebimentos (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      declaracao_id uuid NOT NULL REFERENCES irpf_honorarios(declaracao_id) ON DELETE CASCADE,
      valor numeric(14,2) NOT NULL CHECK (valor > 0),
      recebido_em date NOT NULL,
      forma text,
      registrado_por uuid NOT NULL REFERENCES usuarios(id),
      estornado_em timestamptz, estornado_por uuid REFERENCES usuarios(id), estorno_motivo text,
      created_at timestamptz NOT NULL DEFAULT now(),
      CHECK ((estornado_em IS NULL) = (estorno_motivo IS NULL))
    );
  `);
  pgm.sql(`CREATE INDEX idx_irpf_recebimentos_decl ON irpf_honorario_recebimentos (declaracao_id);`);
  // Só inclusão: a situação atual é a mais recente.
  pgm.sql(`
    CREATE TABLE irpf_situacoes_receita (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      declaracao_id uuid NOT NULL REFERENCES irpf_declaracoes(id) ON DELETE CASCADE,
      situacao text NOT NULL CHECK (situacao IN ('em_processamento','fila_restituicao',
        'restituicao_creditada','processada','com_pendencia','intimacao','outra')),
      detalhe text,
      proxima_acao text CHECK (proxima_acao IN ('verificar_motivo','aguardar','reunir_documentos',
        'retificar','responder_intimacao')),
      prazo_acao date,
      proxima_consulta date,
      registrada_por uuid REFERENCES usuarios(id),
      created_at timestamptz NOT NULL DEFAULT now(),
      CHECK (situacao NOT IN ('com_pendencia','intimacao') OR proxima_acao IS NOT NULL),
      CHECK (situacao <> 'intimacao' OR prazo_acao IS NOT NULL)
    );
  `);
  pgm.sql(`CREATE INDEX idx_irpf_receita_decl ON irpf_situacoes_receita (declaracao_id, id DESC);`);
  // Diz o que mudou, nunca os valores (CPF, renda, honorário).
  pgm.sql(`
    CREATE TABLE irpf_historico (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      declaracao_id uuid REFERENCES irpf_declaracoes(id) ON DELETE SET NULL,
      contribuinte_id uuid REFERENCES irpf_contribuintes(id) ON DELETE SET NULL,
      modulo text NOT NULL,
      descricao text NOT NULL,
      usuario_id uuid REFERENCES usuarios(id),
      usuario_nome text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
  `);
  pgm.sql(`CREATE INDEX idx_irpf_historico_decl ON irpf_historico (declaracao_id, id DESC);`);
  pgm.sql(`CREATE INDEX idx_irpf_historico_contrib ON irpf_historico (contribuinte_id, id DESC);`);

  for (const t of ['irpf_contribuintes', 'irpf_autorizacoes', 'irpf_declaracoes']) {
    pgm.sql(`CREATE TRIGGER trg_${t}_updated BEFORE UPDATE ON ${t}
             FOR EACH ROW EXECUTE FUNCTION set_updated_at();`);
  }

  // --------------------------------------------------------------- Dados iniciais
  pgm.sql(`INSERT INTO irpf_exercicios (ano) VALUES (2027);`);
  pgm.sql(`
    INSERT INTO irpf_colunas (nome, cor, ordem, transmitida, inicial, final) VALUES
      ('Aguardando documentos', '#D97706', 1, false, true,  false),
      ('Documentos em conferência', '#0EA5E9', 2, false, false, false),
      ('Preenchimento', '#4F46E5', 3, false, false, false),
      ('Revisão', '#14B8A6', 4, false, false, false),
      ('Aguardando aprovação do cliente', '#FF8A1E', 5, false, false, false),
      ('Transmitida', '#0E9F6E', 6, true, false, false),
      ('Concluída', '#52473D', 7, true, false, true);
  `);
  const ESPOLIO = `'{espolio_inicial_intermediaria,espolio_final}'`;
  const itens = [
    // [grupo, título, orientação, padrão, obrigatório, naturezas]
    ['Pessoa', 'Dados pessoais e endereço atual', 'Confirme endereço, telefone, profissão e estado civil.', true, true],
    ['Pessoa', 'Dependentes', 'Nome, CPF e data de nascimento de cada um.', true, false],
    ['Pessoa', 'Última declaração e recibo', 'Declaração entregue em {ano_calendario} com o número do recibo.', true, true],
    ['Pessoa', 'Conta ou chave Pix para restituição', 'A chave Pix precisa ser o CPF do titular.', true, false],
    ['Rendimentos', 'Salário, aposentadoria e pró-labore', 'Informe de rendimentos de {ano_calendario} de cada fonte pagadora.', true, true],
    ['Rendimentos', 'Bancos e corretoras', 'Informe de rendimentos financeiros de {ano_calendario} de cada instituição.', true, true],
    ['Rendimentos', 'Lucros e dividendos', 'Informe de cada empresa, com o imposto retido, se houver.', false, true],
    ['Rendimentos', 'Aluguéis', 'Valores recebidos por mês e dados do inquilino.', false, true],
    ['Rendimentos', 'Trabalho autônomo', 'Livro-caixa ou recibos emitidos em {ano_calendario}.', false, true],
    ['Deduções', 'Despesas de saúde', 'Recibos e notas com nome e CPF ou CNPJ de quem prestou o serviço.', true, false],
    ['Deduções', 'Educação', 'Comprovantes do titular e dos dependentes.', true, false],
    ['Deduções', 'Previdência', 'Informe do plano de {ano_calendario}.', false, true],
    ['Deduções', 'Pensão alimentícia e doações', 'Decisão ou escritura e comprovantes.', false, true],
    ['Patrimônio', 'Compra e venda de bens', 'Contratos, escrituras e comprovantes de {ano_calendario}.', false, true],
    ['Patrimônio', 'Renda variável e criptoativos', 'Notas de corretagem, posição em 31/12/{ano_calendario} e apurações mensais.', false, true],
    ['Patrimônio', 'Dívidas e financiamentos', 'Saldo em 31/12/{ano_calendario}.', false, true],
    ['Espólio', 'Certidão de óbito', null, true, true, ESPOLIO],
    ['Espólio', 'Dados do inventariante', null, true, true, ESPOLIO],
    ['Espólio', 'Partilha ou escritura', null, true, true, `'{espolio_final}'`],
    ['Saída do país', 'Data da saída definitiva', null, true, true, `'{saida_definitiva}'`],
    ['Saída do país', 'Comprovante da comunicação de saída', null, true, true, `'{saida_definitiva}'`],
  ];
  const txt = (v) => (v === null ? 'NULL' : `'${v}'`);
  const linhas = itens.map(
    ([g, t, o, p, ob, n], i) => `(${txt(g)}, ${txt(t)}, ${txt(o)}, ${(i + 1) * 10}, ${p}, ${ob}, ${n ?? `'{}'`})`,
  );
  pgm.sql(`INSERT INTO irpf_checklist_modelo
    (grupo, titulo, orientacao, ordem, aplicar_por_padrao, obrigatorio, naturezas) VALUES ${linhas.join(', ')};`);
}

/** @param {MigrationBuilder} pgm */
export async function down(pgm) {
  for (const t of ['historico', 'situacoes_receita', 'honorario_recebimentos', 'honorarios', 'quotas',
    'checklist_itens', 'checklist_modelo', 'dependentes', 'declaracoes', 'colunas', 'exercicio_prazos',
    'exercicios', 'autorizacoes', 'vinculos', 'contribuinte_empresas', 'contribuintes']) {
    pgm.sql(`DROP TABLE irpf_${t};`);
  }
  pgm.sql(`DELETE FROM usuario_permissoes WHERE modulo LIKE 'irpf.%';`);
}
