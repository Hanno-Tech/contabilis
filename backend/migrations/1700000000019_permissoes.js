/**
 * Permissões por módulo e administradores.
 *
 * Quem já usa o sistema continua com tudo o que tinha: cada usuário existente
 * recebe todas as ações dos módulos atuais. Usuários criados depois começam sem
 * acesso, e o administrador libera em Administração > Usuários e permissões.
 *
 * A lista de módulos é uma fotografia do catálogo nesta data (a migration não
 * pode mudar de efeito quando o catálogo mudar).
 *
 * Nenhum administrador é criado aqui: `npm run admin:promover -- <usuario>`.
 */

const TODAS = ['ocorrencias', 'pendencias', 'eventos', 'senhas'];
const MODULOS = [
  // [módulo, editar, excluir] — ver é sempre concedido
  ['clientes', true, false],
  ['pessoal.dashboard', false, false],
  ['pessoal.informacoes', true, false],
  ['pessoal.credenciais', true, false],
  ...TODAS.map((m) => [`pessoal.${m}`, true, true]),
  ['pessoal.entidades', true, true],
  ['pessoal.relatorios', false, false],
  ['pessoal.alteracoes', false, false],
  ['contabil.informacoes', true, false],
  ...TODAS.map((m) => [`contabil.${m}`, true, true]),
  ['contabil.relatorios', false, false],
  ['contabil.alteracoes', false, false],
  ['patrimonio.informacoes', true, false],
  ['patrimonio.imoveis', true, true],
  ['patrimonio.indices', true, true],
  ['patrimonio.contabilizacao', false, false],
  ['patrimonio.relatorios', false, false],
  ['patrimonio.alteracoes', false, false],
];

/** @param {MigrationBuilder} pgm */
export async function up(pgm) {
  pgm.sql(`
    ALTER TABLE usuarios
      ADD COLUMN is_admin boolean NOT NULL DEFAULT false,
      ADD COLUMN version integer NOT NULL DEFAULT 1;
  `);

  pgm.sql(`
    CREATE TABLE usuario_permissoes (
      usuario_id uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
      modulo     text NOT NULL,
      ver        boolean NOT NULL DEFAULT false,
      editar     boolean NOT NULL DEFAULT false,
      excluir    boolean NOT NULL DEFAULT false,
      PRIMARY KEY (usuario_id, modulo),
      CONSTRAINT usuario_permissoes_exige_ver CHECK (ver OR NOT (editar OR excluir))
    );
  `);

  // Quem revelou qual senha. Nunca guarda o valor.
  pgm.sql(`
    CREATE TABLE acessos_senha (
      id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      usuario_id  uuid NOT NULL REFERENCES usuarios(id),
      origem      text NOT NULL CHECK (origem IN ('cliente', 'setor')),
      registro_id uuid NOT NULL,
      rotulo      text NOT NULL,
      created_at  timestamptz NOT NULL DEFAULT now()
    );
  `);
  pgm.sql(`CREATE INDEX acessos_senha_created_at_idx ON acessos_senha (created_at DESC);`);

  // As mudanças de acesso entram na mesma trilha, visíveis só na administração.
  pgm.sql(`ALTER TABLE alteracoes DROP CONSTRAINT alteracoes_setor_check;`);
  pgm.sql(`ALTER TABLE alteracoes ADD CONSTRAINT alteracoes_setor_check
           CHECK (setor IN ('pessoal', 'contabil', 'patrimonio', 'admin'));`);

  const valores = MODULOS.map(([m, e, x]) => `('${m}', true, ${e}, ${x})`).join(', ');
  pgm.sql(`
    INSERT INTO usuario_permissoes (usuario_id, modulo, ver, editar, excluir)
    SELECT u.id, m.modulo, m.ver, m.editar, m.excluir
      FROM usuarios u
     CROSS JOIN (VALUES ${valores}) AS m(modulo, ver, editar, excluir);
  `);
}

/** @param {MigrationBuilder} pgm */
export async function down(pgm) {
  pgm.sql(`DELETE FROM alteracoes WHERE setor = 'admin';`);
  pgm.sql(`ALTER TABLE alteracoes DROP CONSTRAINT alteracoes_setor_check;`);
  pgm.sql(`ALTER TABLE alteracoes ADD CONSTRAINT alteracoes_setor_check
           CHECK (setor IN ('pessoal', 'contabil', 'patrimonio'));`);
  pgm.sql(`DROP TABLE acessos_senha;`);
  pgm.sql(`DROP TABLE usuario_permissoes;`);
  pgm.sql(`ALTER TABLE usuarios DROP COLUMN is_admin, DROP COLUMN version;`);
}
