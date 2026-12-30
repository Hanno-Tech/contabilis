/**
 * Imposto de Renda: arquivos, portal do cliente, Pix e avisos por e-mail.
 *
 * O conteúdo dos arquivos fica no armazenamento (Cloudflare R2, ou um servidor
 * compatível no computador de quem desenvolve); aqui vai só o registro. A chave
 * é aleatória: não revela nome nem CPF.
 */

/** @param {MigrationBuilder} pgm */
export async function up(pgm) {
  // ------------------------------------------------------------- Etapas editáveis
  // etapa_cliente: o que o cliente vê no portal. NULL = ele continua vendo a anterior.
  pgm.sql(`ALTER TABLE irpf_colunas DROP CONSTRAINT irpf_colunas_ordem_key;`);
  pgm.sql(`ALTER TABLE irpf_colunas ADD COLUMN version integer NOT NULL DEFAULT 1,
    ADD COLUMN etapa_cliente text CHECK (etapa_cliente IN
      ('documentos','analise','preenchimento','aprovacao','transmitida'));`);
  pgm.sql(`
    UPDATE irpf_colunas SET etapa_cliente = CASE
      WHEN transmitida THEN 'transmitida' WHEN inicial THEN 'documentos'
      WHEN ordem = 2 THEN 'analise' WHEN ordem = 3 THEN 'preenchimento' WHEN ordem = 5 THEN 'aprovacao' END;
  `);
  pgm.sql(`ALTER TABLE irpf_colunas ADD CHECK (transmitida = COALESCE(etapa_cliente = 'transmitida', false));`);

  // -------------------------------------------------------------- Itens sensíveis
  pgm.sql(`ALTER TABLE irpf_checklist_modelo ADD COLUMN sensivel boolean NOT NULL DEFAULT false;`);
  pgm.sql(`ALTER TABLE irpf_checklist_itens ADD COLUMN sensivel boolean NOT NULL DEFAULT false, ADD UNIQUE (id, declaracao_id);`);
  pgm.sql(`UPDATE irpf_checklist_modelo SET sensivel = true WHERE titulo ILIKE '%saúde%';`);
  pgm.sql(`UPDATE irpf_checklist_itens SET sensivel = true WHERE titulo ILIKE '%saúde%';`);

  // -------------------------------------------------------------------- Arquivos
  pgm.sql(`
    CREATE TABLE irpf_arquivos (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      declaracao_id uuid NOT NULL REFERENCES irpf_declaracoes(id),
      item_id uuid,
      categoria text NOT NULL CHECK (categoria IN
        ('documento','interno','recibo','declaracao','copia_seguranca','darf','comprovante_honorario')),
      quota_numero smallint,
      chave text NOT NULL UNIQUE,
      nome text NOT NULL,
      tipo text NOT NULL,
      tamanho integer NOT NULL CHECK (tamanho > 0),
      situacao text NOT NULL DEFAULT 'aguardando_envio' CHECK (situacao IN ('aguardando_envio','disponivel','bloqueado')),
      antivirus text NOT NULL DEFAULT 'nao_verificado' CHECK (antivirus IN ('nao_verificado','limpo')),
      conferencia text NOT NULL DEFAULT 'aguardando' CHECK (conferencia IN ('aguardando','aprovado','recusado')),
      motivo_recusa text,
      conferido_por uuid REFERENCES usuarios(id), conferido_em timestamptz,
      sensivel boolean NOT NULL DEFAULT false,
      origem text NOT NULL CHECK (origem IN ('equipe','cliente')),
      enviado_por uuid REFERENCES usuarios(id),
      substitui_id uuid REFERENCES irpf_arquivos(id),
      substituido_em timestamptz,
      excluido_em timestamptz, excluido_por uuid REFERENCES usuarios(id),
      created_at timestamptz NOT NULL DEFAULT now(),
      FOREIGN KEY (item_id, declaracao_id) REFERENCES irpf_checklist_itens (id, declaracao_id),
      CHECK ((categoria = 'documento') = (item_id IS NOT NULL)),
      CHECK ((categoria = 'darf') = (quota_numero IS NOT NULL)),
      CHECK (conferencia <> 'recusado' OR motivo_recusa IS NOT NULL)
    );
  `);
  pgm.sql(`CREATE INDEX idx_irpf_arquivos_decl ON irpf_arquivos (declaracao_id);`);
  pgm.sql(`CREATE INDEX idx_irpf_arquivos_item ON irpf_arquivos (item_id);`);
  // Um só recibo, declaração etc. valendo por vez; uma guia por quota.
  pgm.sql(`CREATE UNIQUE INDEX uq_irpf_oficial_vigente ON irpf_arquivos (declaracao_id, categoria, COALESCE(quota_numero, 0))
    WHERE situacao = 'disponivel' AND excluido_em IS NULL AND substituido_em IS NULL
      AND categoria IN ('recibo','declaracao','copia_seguranca','darf');`);
  // Quem abriu qual documento.
  pgm.sql(`
    CREATE TABLE irpf_acessos (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      arquivo_id uuid NOT NULL REFERENCES irpf_arquivos(id),
      ator text NOT NULL CHECK (ator IN ('usuario','cliente')),
      usuario_id uuid REFERENCES usuarios(id),
      ip text,
      created_at timestamptz NOT NULL DEFAULT now()
    );
  `);

  // ------------------------------------------------------- Honorário e configuração
  pgm.sql(`ALTER TABLE irpf_honorarios ADD COLUMN cliente_avisou_em timestamptz;`);
  pgm.sql(`
    CREATE TABLE irpf_configuracao (
      id boolean PRIMARY KEY DEFAULT true CHECK (id),
      pix_chave text, pix_nome text, pix_cidade text,
      avisos_automaticos boolean NOT NULL DEFAULT true,
      version integer NOT NULL DEFAULT 1,
      CHECK (pix_chave IS NULL OR (pix_nome IS NOT NULL AND pix_cidade IS NOT NULL))
    );
  `);
  pgm.sql(`INSERT INTO irpf_configuracao DEFAULT VALUES;`);

  // ---------------------------------------------------------------------- Portal
  // O token do endereço: hash para conferir, cifrado para a equipe copiar de novo.
  pgm.sql(`
    CREATE TABLE irpf_portal_links (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      declaracao_id uuid NOT NULL REFERENCES irpf_declaracoes(id) ON DELETE CASCADE,
      token_hash text NOT NULL UNIQUE,
      token_cifrado text NOT NULL,
      criado_por uuid REFERENCES usuarios(id),
      created_at timestamptz NOT NULL DEFAULT now(),
      expira_em timestamptz NOT NULL,
      revogado_em timestamptz,
      ultimo_acesso timestamptz
    );
  `);
  pgm.sql(`CREATE UNIQUE INDEX uq_irpf_portal_link_ativo ON irpf_portal_links (declaracao_id) WHERE revogado_em IS NULL;`);
  pgm.sql(`
    CREATE TABLE irpf_portal_codigos (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      link_id uuid NOT NULL REFERENCES irpf_portal_links(id) ON DELETE CASCADE,
      codigo_hash text NOT NULL,
      tentativas smallint NOT NULL DEFAULT 0,
      usado_em timestamptz,
      expira_em timestamptz NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
  `);
  pgm.sql(`CREATE INDEX idx_irpf_portal_codigos_link ON irpf_portal_codigos (link_id, created_at DESC);`);
  pgm.sql(`
    CREATE TABLE irpf_portal_sessoes (
      token_hash text PRIMARY KEY,
      link_id uuid NOT NULL REFERENCES irpf_portal_links(id) ON DELETE CASCADE,
      expira_em timestamptz NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
  `);
  // Texto publicado não muda: corrigir é publicar outra versão.
  pgm.sql(`
    CREATE TABLE irpf_termos (
      versao integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      texto text NOT NULL,
      publicado_por uuid REFERENCES usuarios(id),
      publicado_em timestamptz NOT NULL DEFAULT now()
    );
  `);
  pgm.sql(`
    CREATE TABLE irpf_termo_aceites (
      declaracao_id uuid NOT NULL REFERENCES irpf_declaracoes(id) ON DELETE CASCADE,
      termo_versao integer NOT NULL REFERENCES irpf_termos(versao),
      ip text,
      aceito_em timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (declaracao_id, termo_versao)
    );
  `);
  pgm.sql(`
    INSERT INTO irpf_termos (texto) VALUES (
'MODELO: revise com o jurídico antes de usar com clientes.

1. Os documentos e informações que envio por esta página são verdadeiros e completos. Respondo por eles perante a Receita Federal.
2. O escritório usa esses dados só para preparar, entregar e acompanhar a minha declaração de Imposto de Renda, e os guarda pelo prazo exigido em lei.
3. Os documentos podem ficar armazenados em servidores fora do Brasil, com acesso restrito à equipe responsável.
4. Tenho autorização para enviar os dados das outras pessoas incluídas na declaração, como dependentes.
5. Vou conferir o resultado antes de aprovar a entrega.');
  `);

  // --------------------------------------------------------------------- E-mails
  pgm.sql(`
    CREATE TABLE irpf_emails (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      declaracao_id uuid NOT NULL REFERENCES irpf_declaracoes(id) ON DELETE CASCADE,
      tipo text NOT NULL CHECK (tipo IN ('acesso','pendencias','aprovacao','transmitida','honorario')),
      situacao text NOT NULL CHECK (situacao IN ('enviado','falhou')),
      enviado_por text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
  `);
  pgm.sql(`CREATE INDEX idx_irpf_emails_decl ON irpf_emails (declaracao_id, id DESC);`);
}

/** @param {MigrationBuilder} pgm */
export async function down(pgm) {
  for (const t of ['emails', 'termo_aceites', 'termos', 'portal_sessoes', 'portal_codigos', 'portal_links', 'configuracao', 'acessos', 'arquivos']) {
    pgm.sql(`DROP TABLE irpf_${t};`);
  }
  pgm.sql(`ALTER TABLE irpf_honorarios DROP COLUMN cliente_avisou_em;`);
  pgm.sql(`ALTER TABLE irpf_checklist_itens DROP COLUMN sensivel, DROP CONSTRAINT irpf_checklist_itens_id_declaracao_id_key;`);
  pgm.sql(`ALTER TABLE irpf_checklist_modelo DROP COLUMN sensivel;`);
  pgm.sql(`ALTER TABLE irpf_colunas DROP COLUMN etapa_cliente, DROP COLUMN version;`);
  pgm.sql(`ALTER TABLE irpf_colunas ADD CONSTRAINT irpf_colunas_ordem_key UNIQUE (ordem);`);
}
