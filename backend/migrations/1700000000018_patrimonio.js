/**
 * Migration — Setor de patrimônio.
 *
 * 1) `patrimonio_empresa`: dados gerais de cada empresa no setor (contas e
 *    históricos usados na contabilização do IPTU).
 * 2) `imovel_exercicios`: histórico anual do valor venal, alíquota e IPTU.
 * 3) `indices_municipais`: índice de atualização do valor venal por município e ano.
 * 4) A trilha de alterações passa a aceitar o setor 'patrimonio'.
 *
 * As colunas antigas `imoveis.valor_venal` e `imoveis.indice_atualizacao`
 * deixam de ser usadas, mas ficam no banco. O valor venal já cadastrado vira o
 * exercício de 2026 no histórico.
 * @typedef {import('node-pg-migrate').MigrationBuilder} MigrationBuilder
 */

export const shorthands = undefined;

/** @param {MigrationBuilder} pgm */
export async function up(pgm) {
  pgm.sql(`
    CREATE TABLE patrimonio_empresa (
      id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      cliente_id             uuid NOT NULL UNIQUE REFERENCES clientes(id) ON DELETE CASCADE,
      iptu_anual_debito      text,
      iptu_anual_credito     text,
      iptu_anual_historico   text,
      iptu_mensal_debito     text,
      iptu_mensal_credito    text,
      iptu_mensal_historico  text,
      codigo_filial          text,
      centro_custo_debito    text,
      centro_custo_credito   text,
      observacoes            text,
      version                integer NOT NULL DEFAULT 1,
      created_at             timestamptz NOT NULL DEFAULT now(),
      updated_at             timestamptz NOT NULL DEFAULT now()
    );
  `);
  pgm.sql(`CREATE TRIGGER trg_patrimonio_empresa_updated BEFORE UPDATE ON patrimonio_empresa
           FOR EACH ROW EXECUTE FUNCTION set_updated_at();`);

  pgm.sql(`
    CREATE TABLE imovel_exercicios (
      id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      imovel_id    uuid NOT NULL REFERENCES imoveis(id) ON DELETE CASCADE,
      exercicio    integer NOT NULL CHECK (exercicio BETWEEN 1900 AND 2200),
      valor_venal  numeric(14,2) NOT NULL,
      aliquota     numeric(9,6),             -- em % (0,5 = 0,5%)
      valor_iptu   numeric(14,2),            -- só quando difere de venal x alíquota
      indice       numeric(9,4),             -- % aplicado, quando calculado
      origem       text NOT NULL DEFAULT 'manual' CHECK (origem IN ('manual', 'calculado')),
      created_at   timestamptz NOT NULL DEFAULT now(),
      updated_at   timestamptz NOT NULL DEFAULT now(),
      UNIQUE (imovel_id, exercicio)
    );
  `);
  pgm.sql(`CREATE TRIGGER trg_imovel_exercicios_updated BEFORE UPDATE ON imovel_exercicios
           FOR EACH ROW EXECUTE FUNCTION set_updated_at();`);
  pgm.sql(`
    INSERT INTO imovel_exercicios (imovel_id, exercicio, valor_venal)
    SELECT id, 2026, valor_venal FROM imoveis WHERE valor_venal IS NOT NULL;
  `);

  pgm.sql(`
    CREATE TABLE indices_municipais (
      id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      municipio        text NOT NULL,
      municipio_chave  text NOT NULL,        -- sem acento e em minúsculas
      exercicio        integer NOT NULL CHECK (exercicio BETWEEN 1900 AND 2200),
      percentual       numeric(9,4) NOT NULL,
      created_at       timestamptz NOT NULL DEFAULT now(),
      updated_at       timestamptz NOT NULL DEFAULT now(),
      UNIQUE (municipio_chave, exercicio)
    );
  `);
  pgm.sql(`CREATE TRIGGER trg_indices_municipais_updated BEFORE UPDATE ON indices_municipais
           FOR EACH ROW EXECUTE FUNCTION set_updated_at();`);

  pgm.sql(`ALTER TABLE alteracoes DROP CONSTRAINT alteracoes_setor_check;`);
  pgm.sql(`ALTER TABLE alteracoes ADD CONSTRAINT alteracoes_setor_check
           CHECK (setor IN ('pessoal', 'contabil', 'patrimonio'));`);
  pgm.sql(`UPDATE alteracoes SET setor = 'patrimonio' WHERE entidade = 'imovel';`);
}

/** @param {MigrationBuilder} pgm */
export async function down(pgm) {
  pgm.sql(`UPDATE alteracoes SET setor = 'contabil' WHERE entidade = 'imovel';`);
  pgm.sql(`DELETE FROM alteracoes WHERE setor = 'patrimonio';`);
  pgm.sql(`ALTER TABLE alteracoes DROP CONSTRAINT alteracoes_setor_check;`);
  pgm.sql(`ALTER TABLE alteracoes ADD CONSTRAINT alteracoes_setor_check
           CHECK (setor IN ('pessoal', 'contabil'));`);
  pgm.sql(`DROP TABLE indices_municipais;`);
  pgm.sql(`DROP TABLE imovel_exercicios;`);
  pgm.sql(`DROP TABLE patrimonio_empresa;`);
}
