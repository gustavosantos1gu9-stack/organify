import type { Metadata } from "next";

export const metadata: Metadata = { title: "Exclusão de dados | SALX Convert" };

const s = {
  pagina: { minHeight: "100vh", background: "#F3F5F7", color: "#0A1826", padding: "48px 20px" } as const,
  caixa: { maxWidth: 760, margin: "0 auto", background: "#fff", borderRadius: 12, padding: "36px 32px", lineHeight: 1.65, fontSize: 15 } as const,
  h1: { fontSize: 26, margin: "0 0 20px", color: "#0A1826" } as const,
  h2: { fontSize: 17, margin: "28px 0 8px", color: "#144E73" } as const,
};

export default function ExclusaoDeDados() {
  return (
    <main style={s.pagina}>
      <article style={s.caixa}>
        <h1 style={s.h1}>Como excluir seus dados da SALX Convert</h1>

        <p>Você pode remover a qualquer momento o acesso da SALX Convert à sua conta do Facebook e pedir a exclusão dos dados guardados pela plataforma.</p>

        <h2 style={s.h2}>Remover o acesso pelo Facebook</h2>
        <ol>
          <li>No Facebook, abra Configurações e privacidade e depois Configurações.</li>
          <li>Entre em Apps e sites.</li>
          <li>Encontre Salx Digital e clique em Remover.</li>
        </ol>

        <h2 style={s.h2}>Pedir a exclusão dos dados guardados</h2>
        <p>Envie um e-mail para <a href="mailto:gustavosantos1gu91@gmail.com?subject=Exclus%C3%A3o%20de%20dados" style={{ color: "#1C6CA6" }}>gustavosantos1gu91@gmail.com</a> com o assunto &quot;Exclusão de dados&quot;, informando o nome e o e-mail ou telefone usados na plataforma. Excluímos os dados e os acessos guardados em até 30 dias e confirmamos por e-mail.</p>
      </article>
    </main>
  );
}
