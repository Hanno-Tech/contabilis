/**
 * Migration — grupo "Valores" do controle de imóveis: valor da
 * integralização/compra, valor atualizado pelo IPCA e valor referencial (Sinter).
 * @typedef {import('node-pg-migrate').MigrationBuilder} MigrationBuilder
 */

export const shorthands = undefined;

/** @param {MigrationBuilder} pgm */
export async function up(pgm) {
  pgm.sql(`
    ALTER TABLE imoveis
      ADD COLUMN valor_integralizacao    numeric(14,2),
      ADD COLUMN valor_ipca              numeric(14,2),
      ADD COLUMN valor_referencial_sinter numeric(14,2);
  `);
}

/** @param {MigrationBuilder} pgm */
export async function down(pgm) {
  pgm.sql(`
    ALTER TABLE imoveis
      DROP COLUMN valor_integralizacao,
      DROP COLUMN valor_ipca,
      DROP COLUMN valor_referencial_sinter;
  `);
}
