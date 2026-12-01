import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)

const AGENCIA_ID = '32cdce6e-4664-4ac6-979d-6d68a1a68745'

export async function POST(req: NextRequest) {
  const { id } = await req.json()

  if (!id) {
    return NextResponse.json({ error: 'ID obrigatório.' }, { status: 400 })
  }

  // Buscar cadastro
  const { data: cadastro, error: fetchError } = await supabase
    .from('cadastros_clientes')
    .select('*')
    .eq('id', id)
    .single()

  if (fetchError || !cadastro) {
    return NextResponse.json({ error: 'Cadastro não encontrado.' }, { status: 404 })
  }

  // Já está na Carteira (aprovado antes): não duplicar
  const { data: jaExiste } = await supabase.from('controle_clientes').select('id').eq('cadastro_id', id).limit(1)
  if (jaExiste?.length) {
    if (cadastro.status === 'pendente' || cadastro.status === 'notificado') {
      await supabase.from('cadastros_clientes').update({ status: 'aprovado' }).eq('id', id)
    }
    return NextResponse.json({ ok: true, ja_existia: true })
  }

  // Data de entrada = data que respondeu o formulário
  const dataEntrada = new Date(cadastro.criado_em)
    .toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })

  // Descobrir próxima ordem (sempre no final da lista)
  const { data: maxOrdem } = await supabase.from('controle_clientes').select('ordem').eq('agencia_id', AGENCIA_ID).order('ordem', { ascending: false }).limit(1).single()
  const proximaOrdem = (maxOrdem?.ordem || 0) + 1

  // Criar em controle_clientes
  const { error: insertError } = await supabase.from('controle_clientes').insert({
    agencia_id: AGENCIA_ID,
    ordem: proximaOrdem,
    nome: cadastro.nome,
    status: 'entrada',
    data_entrada: dataEntrada,
    faturamento_medio: cadastro.faturamento_medio,
    investimento_mensal: 0,
    instagram: '',
    data_inicio_campanha: '',
    agendamentos: '',
    progresso_gestor: '',
    progresso_consultor: '',
    feed: '',
    feedback: '',
    sdr: '',
    head_squad: '',
    consultor: '',
    gestor: '',
    squad: '',
    ultimo_aumento: '',
    acao: '',
    acao_feita: '',
    otimizacoes: '',
    tarefas: '',
    datas_otimizacoes: '',
    motivo: '',
    razao_nome: cadastro.cnpj,
    grupo: '',
    cadastro_id: id,
    created_at: new Date().toISOString(),
  })

  if (insertError) {
    return NextResponse.json({ error: 'Erro ao criar cliente.' }, { status: 500 })
  }

  // Atualizar status do cadastro para aprovado (sem desfazer um contrato já em andamento/enviado)
  if (!String(cadastro.status || '').startsWith('contrato_') && cadastro.status !== 'ativado') {
    await supabase.from('cadastros_clientes').update({ status: 'aprovado' }).eq('id', id)
  }

  return NextResponse.json({ ok: true })
}
