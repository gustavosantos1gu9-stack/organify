import type { Metadata } from "next";

export const metadata: Metadata = { title: "Política de Privacidade | SALX Convert" };

const s = {
  pagina: { minHeight: "100vh", background: "#F3F5F7", color: "#0A1826", padding: "48px 20px" } as const,
  caixa: { maxWidth: 760, margin: "0 auto", background: "#fff", borderRadius: 12, padding: "36px 32px", lineHeight: 1.65, fontSize: 15 } as const,
  h1: { fontSize: 26, margin: "0 0 4px", color: "#0A1826" } as const,
  h2: { fontSize: 17, margin: "28px 0 8px", color: "#144E73" } as const,
  muted: { color: "#144E73", fontSize: 13, margin: "0 0 24px" } as const,
};

export default function Privacidade() {
  return (
    <main style={s.pagina}>
      <article style={s.caixa}>
        <h1 style={s.h1}>Política de Privacidade</h1>
        <p style={s.muted}>SALX Convert, plataforma da Salx Digital. Atualizada em 1 de dezembro de 2026.</p>

        <p>Esta política explica quais dados a SALX Convert trata, para que eles são usados e como você pode pedir a exclusão. A plataforma é usada pela Salx Digital e pelas profissionais atendidas por ela para gerenciar campanhas de anúncios, atendimento por WhatsApp e relatórios de desempenho.</p>

        <h2 style={s.h2}>Dados que tratamos</h2>
        <p>Quando uma conta do Facebook é conectada, a plataforma acessa as contas de anúncio, páginas, perfis do Instagram, pixels e dados de desempenho de anúncios autorizados pela pessoa que conectou. Também guardamos os dados de cadastro de quem usa a plataforma (nome, e-mail e telefone) e as conversas e contatos recebidos pelos canais de atendimento conectados pela própria cliente.</p>

        <h2 style={s.h2}>Para que usamos</h2>
        <p>Os dados servem para criar e acompanhar campanhas, gerar relatórios para a cliente, organizar o atendimento dos contatos e medir resultados. Não vendemos dados a terceiros e não usamos os dados para nenhuma finalidade fora da prestação do serviço.</p>

        <h2 style={s.h2}>Compartilhamento</h2>
        <p>Os dados são processados por fornecedores necessários ao funcionamento da plataforma, como hospedagem e banco de dados, e pela Meta quando campanhas são criadas ou consultadas na conta de anúncio da cliente.</p>

        <h2 style={s.h2}>Armazenamento e segurança</h2>
        <p>Os dados ficam em servidores com acesso restrito e conexões criptografadas. Os acessos do Facebook ficam guardados apenas enquanto a conexão estiver ativa e podem ser removidos a qualquer momento.</p>

        <h2 style={s.h2}>Seus direitos e exclusão de dados</h2>
        <p>Você pode pedir acesso, correção ou exclusão dos seus dados, conforme a LGPD. Veja como pedir a exclusão em <a href="/exclusao-de-dados" style={{ color: "#1C6CA6" }}>Exclusão de dados</a>.</p>

        <h2 style={s.h2}>Contato</h2>
        <p>Salx Digital: <a href="mailto:gustavosantos1gu91@gmail.com" style={{ color: "#1C6CA6" }}>gustavosantos1gu91@gmail.com</a></p>
      </article>
    </main>
  );
}
