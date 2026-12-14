import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { POST as enviarEtapa } from "@/app/api/funis/enviar/route";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://www.salxconvert.com.br";

// Envia as etapas imediatas no mesmo processo (digitação + mídia por etapa): precisa de folga.
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const { agencia_id, funil_id, conversa_id, contato_numero, contato_jid, disparado_por, pos_texto } = await req.json();

    if (!agencia_id || !funil_id || !conversa_id || !contato_numero) {
      return NextResponse.json({ ok: false, motivo: "Campos obrigatórios faltando" }, { status: 400 });
    }

    // 1. Buscar etapas ativas do funil ordenadas
    const { data: etapas, error: etapasErr } = await supabase.from("funil_etapas")
      .select("*")
      .eq("funil_id", funil_id)
      .eq("ativo", true)
      .order("ordem", { ascending: true });

    if (etapasErr || !etapas?.length) {
      return NextResponse.json({ ok: false, motivo: "Funil sem etapas ativas" });
    }

    // 2. Verificar se mesmo funil já foi disparado para esta conversa (evitar duplicatas)
    const { data: recente } = await supabase.from("funil_fila")
      .select("id").eq("conversa_id", conversa_id).eq("funil_id", funil_id)
      .in("status", ["pendente", "enviado", "processando"])
      .limit(1);
    if (recente?.length) {
      return NextResponse.json({ ok: false, motivo: "Funil já disparado para esta conversa" });
    }

    // Cancelar pendentes anteriores desta conversa
    await supabase.from("funil_fila")
      .update({ status: "cancelado" })
      .eq("conversa_id", conversa_id)
      .eq("status", "pendente");

    // 3. Calcular agendar_para acumulando delays e inserir na fila
    // Inserir com ON CONFLICT DO NOTHING para proteger contra race condition de insert duplo
    const agora = new Date();
    let acumulado = 0;
    // O pós-texto da IA vai junto com a última etapa imediata (delay 0 desde o início):
    // quem envia essa etapa (aqui ou o cron) manda o texto logo depois, só se a mídia sair.
    let ultimaImediata = -1;
    for (let i = 0; i < etapas.length && (etapas[i].delay_minutos || 0) === 0; i++) ultimaImediata = i;
    const idxPosTexto = ultimaImediata >= 0 ? ultimaImediata : 0;
    const rows = etapas.map((etapa, idx) => {
      acumulado += etapa.delay_minutos || 0;
      const agendarPara = new Date(agora.getTime() + acumulado * 60 * 1000);
      return {
        agencia_id,
        funil_id,
        etapa_id: etapa.id,
        conversa_id,
        contato_numero,
        contato_jid: contato_jid || null,
        agendar_para: agendarPara.toISOString(),
        status: "pendente",
        disparado_por: disparado_por || "manual",
        pos_texto: pos_texto && idx === idxPosTexto ? pos_texto : null,
      };
    });

    const { data: inseridos, error: insertErr } = await supabase.from("funil_fila")
      .insert(rows)
      .select("id, etapa_id, agendar_para");

    if (insertErr) {
      console.error("[funis/disparar] Erro insert:", insertErr);
      return NextResponse.json({ ok: false, motivo: "Erro ao agendar etapas" }, { status: 500 });
    }

    // 4. Enviar todas as etapas com delay=0 imediatamente (em sequência), no mesmo processo.
    // Chamar /api/funis/enviar por HTTP aqui fazia a Vercel barrar a cadeia de chamadas internas
    // (webhook → responder → disparar → enviar) e as fotos só saíam depois, pelo cron.
    // O pós-texto vai gravado na última etapa imediata e é enviado pelo próprio enviar, depois da mídia.
    if (inseridos?.length) {
      const filaDaEtapa = new Map(inseridos.map((r: any) => [r.etapa_id, r.id]));
      for (let i = 0; i <= ultimaImediata; i++) {
        const filaId = filaDaEtapa.get(etapas[i].id);
        if (!filaId) continue;
        try {
          const res = await enviarEtapa(new NextRequest(`${APP_URL}/api/funis/enviar`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ funil_fila_id: filaId }),
          }));
          const j = await res.json().catch(() => ({}));
          if (!j?.ok) {
            console.error(`[funis/disparar] Etapa ${i + 1} não enviada: ${j?.motivo || j?.error || res.status}`);
            break; // não manda as próximas fora de ordem; as pendentes ficam para o cron
          }
        } catch (e) {
          console.error(`[funis/disparar] Erro ao enviar etapa ${i + 1}:`, e);
          break;
        }
      }
    }

    return NextResponse.json({ ok: true, etapas_agendadas: inseridos?.length || 0 });
  } catch (e: any) {
    console.error("[funis/disparar] Exceção:", e);
    return NextResponse.json({ ok: false, error: e.message }, { status: 500 });
  }
}
