import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { Layout, primeiraTela } from './components/Layout';
import { useAuth } from './auth/AuthContext';
import { RequerAdmin, RequerPermissao, SemAcesso } from './auth/permissao';
import type { AcaoPermissao, Modulo } from './lib/permissoes';
import { ProtectedRoute } from './auth/ProtectedRoute';
import { LoginPage } from './pages/LoginPage';
import { ClientesListPage } from './pages/ClientesListPage';
import { ClienteDetailPage } from './pages/ClienteDetailPage';
import { ClienteFormPage } from './pages/ClienteFormPage';
import { InformacoesGeraisListPage } from './pages/InformacoesGeraisListPage';
import { InformacoesGeraisFormPage } from './pages/InformacoesGeraisFormPage';
import { AlteracoesPage } from './pages/AlteracoesPage';
import { OcorrenciasListPage } from './pages/OcorrenciasListPage';
import { OcorrenciaFormPage } from './pages/OcorrenciaFormPage';
import { PendenciasListPage } from './pages/PendenciasListPage';
import { PendenciaFormPage } from './pages/PendenciaFormPage';
import { EventosListPage } from './pages/EventosListPage';
import { EventoFormPage } from './pages/EventoFormPage';
import { RelatoriosPage } from './pages/RelatoriosPage';
import { SenhasSetorListPage } from './pages/SenhasSetorListPage';
import { SenhaSetorFormPage } from './pages/SenhaSetorFormPage';
import { EntidadesListPage } from './pages/EntidadesListPage';
import { EntidadeFormPage } from './pages/EntidadeFormPage';
import { DashboardPage } from './pages/DashboardPage';
import { ContabilClientesListPage } from './pages/ContabilClientesListPage';
import { ContabilClienteDetailPage } from './pages/ContabilClienteDetailPage';
import { ContabilClienteFormPage } from './pages/ContabilClienteFormPage';
import { ImoveisListPage } from './pages/ImoveisListPage';
import { ImovelFormPage } from './pages/ImovelFormPage';
import { PatrimonioEmpresasPage } from './pages/PatrimonioEmpresasPage';
import { PatrimonioEmpresaPage } from './pages/PatrimonioEmpresaPage';
import { IndicesPage } from './pages/IndicesPage';
import { ContabilizacaoPage } from './pages/ContabilizacaoPage';
import { AlteracoesIrpfPage } from './pages/irpf/AlteracoesIrpfPage';
import { PainelIrpfPage } from './pages/irpf/PainelIrpfPage';
import { RelatoriosIrpfPage } from './pages/irpf/RelatoriosIrpfPage';
import { PortalPage } from './pages/portal/PortalPage';
import { AlertasPage } from './pages/irpf/AlertasPage';
import { ConfiguracoesIrpfPage } from './pages/irpf/ConfiguracoesIrpfPage';
import { ContribuintePage } from './pages/irpf/ContribuintePage';
import { ContribuintesPage } from './pages/irpf/ContribuintesPage';
import { DeclaracaoPage } from './pages/irpf/DeclaracaoPage';
import { QuadroPage } from './pages/irpf/QuadroPage';
import { AdminUsuariosPage } from './pages/admin/AdminUsuariosPage';
import { AdminUsuarioPage } from './pages/admin/AdminUsuarioPage';

function RedirecionaImoveis() {
  const { pathname, search } = useLocation();
  return <Navigate to={pathname.replace('/contabil', '/patrimonio') + search} replace />;
}

/** Tela que exige a permissão (ver, se não disser outra). */
const com = (modulo: Modulo, tela: ReactNode, acao?: AcaoPermissao) => (
  <RequerPermissao modulo={modulo} acao={acao}>
    {tela}
  </RequerPermissao>
);

/** Entrada do sistema: o painel, ou a primeira tela que a pessoa pode abrir. */
function Inicio() {
  const { pode, isAdmin } = useAuth();
  if (pode('pessoal.dashboard', 'ver')) return <DashboardPage />;
  const destino = primeiraTela(pode, isAdmin);
  if (destino) return <Navigate to={destino} replace />;
  return (
    <SemAcesso
      titulo="Seu acesso ainda não foi liberado"
      texto="Peça a um administrador para liberar os módulos que você usa."
    />
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      {/* Página do cliente: fora do sistema, com sessão própria */}
      <Route path="/cliente" element={<PortalPage />} />
      <Route element={<ProtectedRoute />}>
        <Route element={<Layout />}>
          <Route path="/" element={<Inicio />} />
          <Route path="/informacoes-gerais" element={com('clientes', <InformacoesGeraisListPage />)} />
          <Route path="/informacoes-gerais/novo" element={com('clientes', <InformacoesGeraisFormPage mode="create" />, 'editar')} />
          <Route path="/informacoes-gerais/:id/editar" element={com('clientes', <InformacoesGeraisFormPage mode="edit" />)} />
          <Route path="/clientes" element={com('pessoal.informacoes', <ClientesListPage />)} />
          <Route path="/clientes/:id" element={com('pessoal.informacoes', <ClienteDetailPage />)} />
          <Route path="/clientes/:id/editar" element={com('pessoal.informacoes', <ClienteFormPage />, 'editar')} />
          <Route path="/alteracoes" element={com('pessoal.alteracoes', <AlteracoesPage />)} />
          <Route path="/ocorrencias" element={com('pessoal.ocorrencias', <OcorrenciasListPage />)} />
          <Route path="/ocorrencias/nova" element={com('pessoal.ocorrencias', <OcorrenciaFormPage mode="create" />, 'editar')} />
          <Route path="/ocorrencias/:id/editar" element={com('pessoal.ocorrencias', <OcorrenciaFormPage mode="edit" />)} />
          <Route path="/pendencias" element={com('pessoal.pendencias', <PendenciasListPage />)} />
          <Route path="/pendencias/nova" element={com('pessoal.pendencias', <PendenciaFormPage mode="create" />, 'editar')} />
          <Route path="/pendencias/:id/editar" element={com('pessoal.pendencias', <PendenciaFormPage mode="edit" />)} />
          <Route path="/eventos-futuros" element={com('pessoal.eventos', <EventosListPage />)} />
          <Route path="/eventos-futuros/novo" element={com('pessoal.eventos', <EventoFormPage mode="create" />, 'editar')} />
          <Route path="/eventos-futuros/:id/editar" element={com('pessoal.eventos', <EventoFormPage mode="edit" />)} />
          <Route path="/relatorios" element={com('pessoal.relatorios', <RelatoriosPage />)} />
          <Route path="/senhas-setor" element={com('pessoal.senhas', <SenhasSetorListPage />)} />
          <Route path="/senhas-setor/nova" element={com('pessoal.senhas', <SenhaSetorFormPage mode="create" />, 'editar')} />
          <Route path="/senhas-setor/:id/editar" element={com('pessoal.senhas', <SenhaSetorFormPage mode="edit" />, 'editar')} />
          <Route path="/entidades" element={com('pessoal.entidades', <EntidadesListPage />)} />
          <Route path="/entidades/novo" element={com('pessoal.entidades', <EntidadeFormPage mode="create" />, 'editar')} />
          <Route path="/entidades/:id/editar" element={com('pessoal.entidades', <EntidadeFormPage mode="edit" />)} />

          {/* Setor contábil — as telas compartilhadas recebem o setor por prop */}
          <Route path="/contabil" element={<Navigate to="/contabil/clientes" replace />} />
          <Route path="/contabil/clientes" element={com('contabil.informacoes', <ContabilClientesListPage />)} />
          <Route path="/contabil/clientes/:id" element={com('contabil.informacoes', <ContabilClienteDetailPage />)} />
          <Route path="/contabil/clientes/:id/editar" element={com('contabil.informacoes', <ContabilClienteFormPage />, 'editar')} />
          {/* Os imóveis saíram do contábil: links antigos vão para o setor de imóveis */}
          <Route path="/contabil/imoveis/*" element={<RedirecionaImoveis />} />
          <Route path="/contabil/ocorrencias" element={com('contabil.ocorrencias', <OcorrenciasListPage key="contabil" setor="contabil" />)} />
          <Route path="/contabil/ocorrencias/nova" element={com('contabil.ocorrencias', <OcorrenciaFormPage key="contabil" mode="create" setor="contabil" />, 'editar')} />
          <Route path="/contabil/ocorrencias/:id/editar" element={com('contabil.ocorrencias', <OcorrenciaFormPage key="contabil" mode="edit" setor="contabil" />)} />
          <Route path="/contabil/pendencias" element={com('contabil.pendencias', <PendenciasListPage key="contabil" setor="contabil" />)} />
          <Route path="/contabil/pendencias/nova" element={com('contabil.pendencias', <PendenciaFormPage key="contabil" mode="create" setor="contabil" />, 'editar')} />
          <Route path="/contabil/pendencias/:id/editar" element={com('contabil.pendencias', <PendenciaFormPage key="contabil" mode="edit" setor="contabil" />)} />
          <Route path="/contabil/eventos-futuros" element={com('contabil.eventos', <EventosListPage key="contabil" setor="contabil" />)} />
          <Route path="/contabil/eventos-futuros/novo" element={com('contabil.eventos', <EventoFormPage key="contabil" mode="create" setor="contabil" />, 'editar')} />
          <Route path="/contabil/eventos-futuros/:id/editar" element={com('contabil.eventos', <EventoFormPage key="contabil" mode="edit" setor="contabil" />)} />
          <Route path="/contabil/senhas-setor" element={com('contabil.senhas', <SenhasSetorListPage key="contabil" setor="contabil" />)} />
          <Route path="/contabil/senhas-setor/nova" element={com('contabil.senhas', <SenhaSetorFormPage key="contabil" mode="create" setor="contabil" />, 'editar')} />
          <Route path="/contabil/senhas-setor/:id/editar" element={com('contabil.senhas', <SenhaSetorFormPage key="contabil" mode="edit" setor="contabil" />, 'editar')} />
          <Route path="/contabil/relatorios" element={com('contabil.relatorios', <RelatoriosPage key="contabil" setor="contabil" />)} />
          <Route path="/contabil/alteracoes" element={com('contabil.alteracoes', <AlteracoesPage key="contabil" setor="contabil" />)} />

          {/* Setor de imóveis (rotas em /patrimonio) */}
          <Route path="/patrimonio" element={<Navigate to="/patrimonio/empresas" replace />} />
          <Route path="/patrimonio/empresas" element={com('patrimonio.informacoes', <PatrimonioEmpresasPage />)} />
          <Route path="/patrimonio/empresas/:id" element={com('patrimonio.informacoes', <PatrimonioEmpresaPage />)} />
          <Route path="/patrimonio/imoveis" element={com('patrimonio.imoveis', <ImoveisListPage />)} />
          <Route path="/patrimonio/imoveis/novo" element={com('patrimonio.imoveis', <ImovelFormPage key="novo" mode="create" />, 'editar')} />
          <Route path="/patrimonio/imoveis/:id/editar" element={com('patrimonio.imoveis', <ImovelFormPage key="editar" mode="edit" />)} />
          <Route path="/patrimonio/indices" element={com('patrimonio.indices', <IndicesPage />)} />
          <Route path="/patrimonio/contabilizacao" element={com('patrimonio.contabilizacao', <ContabilizacaoPage />)} />
          <Route path="/patrimonio/relatorios" element={com('patrimonio.relatorios', <RelatoriosPage key="patrimonio" setor="patrimonio" />)} />
          <Route path="/patrimonio/alteracoes" element={com('patrimonio.alteracoes', <AlteracoesPage key="patrimonio" setor="patrimonio" />)} />

          {/* Imposto de Renda */}
          <Route path="/irpf" element={<Navigate to="/irpf/quadro" replace />} />
          <Route path="/irpf/quadro" element={com('irpf.declaracoes', <QuadroPage />)} />
          <Route path="/irpf/declaracoes/:id" element={com('irpf.declaracoes', <DeclaracaoPage />)} />
          <Route path="/irpf/painel" element={com('irpf.painel', <PainelIrpfPage />)} />
          <Route path="/irpf/relatorios" element={com('irpf.relatorios', <RelatoriosIrpfPage />)} />
          <Route path="/irpf/alteracoes" element={com('irpf.alteracoes', <AlteracoesIrpfPage />)} />
          <Route path="/irpf/alertas" element={com('irpf.painel', <AlertasPage />)} />
          <Route path="/irpf/contribuintes" element={com('irpf.contribuintes', <ContribuintesPage />)} />
          <Route path="/irpf/contribuintes/novo" element={com('irpf.contribuintes', <ContribuintePage key="novo" />, 'editar')} />
          <Route path="/irpf/contribuintes/:id" element={com('irpf.contribuintes', <ContribuintePage />)} />
          <Route path="/irpf/configuracoes" element={com('irpf.configuracoes', <ConfiguracoesIrpfPage />)} />

          {/* Administração */}
          <Route path="/admin/usuarios" element={<RequerAdmin><AdminUsuariosPage /></RequerAdmin>} />
          <Route path="/admin/usuarios/:id" element={<RequerAdmin><AdminUsuarioPage /></RequerAdmin>} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
