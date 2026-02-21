const express = require('express');
const router = express.Router();
const { Op } = require('sequelize');

const Checklist = require('../Models/Checklist');
const Motorista = require('../Models/Motorista');
const Veiculo = require('../Models/Veiculo');


// ✅ middleware genérico (admin / interno)
const Login = require('../Middleware/Login');

// Rota para exibir a página de relatórios
router.get('/relatorio', Login, async (req, res) => {
  try {
    const motoristas = await Motorista.findAll({
      attributes: ['id', 'nomeCompleto'],
      order: [['nomeCompleto', 'ASC']]
    });
    res.render('relatorio', { motoristas: motoristas || [] });
  } catch (error) {
    console.error('❌ Erro ao carregar página de relatório:', error);
    res.render('relatorio', { motoristas: [] });
  }
});

// ✅ ROTA DE BUSCA DE MOTORISTAS
router.get('/api/motoristas/search', Login, async (req, res) => {
  try {
    const { q } = req.query;

    if (!q || q.length < 2) return res.json([]);

    const motoristas = await Motorista.findAll({
      where: { nomeCompleto: { [Op.like]: `%${q}%` } },
      attributes: ['id', 'nomeCompleto', 'CPF', 'telefone', 'filial'],
      order: [['nomeCompleto', 'ASC']],
      limit: 10
    });

    res.json(motoristas);
  } catch (error) {
    console.error('❌ Erro ao buscar motoristas:', error);
    res.status(500).json({
      error: 'Erro ao buscar motoristas',
      details: error.message
    });
  }
});

// ✅ ROTA PARA BUSCAR VEÍCULOS DE UM MOTORISTA
router.get('/api/motorista/:id/veiculos', Login, async (req, res) => {
  try {
    const { id } = req.params;

    const veiculos = await Veiculo.findAll({
      where: { idMotorista: id },
      attributes: [
        'id', 'numeroPlaca', 'marcaModelo', 'cor',
        'autonomiaGasolina', 'autonomiaEtanol', 'autonomiaDiesel', 'autonomiaGas',
        'tipoCombustivel'
      ],
      order: [['numeroPlaca', 'ASC']]
    });

    res.json(veiculos);
  } catch (error) {
    console.error('❌ Erro ao buscar veículos do motorista:', error);
    res.status(500).json({ error: 'Erro ao buscar veículos' });
  }
});

// ✅ ROTA DE TESTE
router.get('/api/test/motoristas', Login, async (req, res) => {
  try {
    const totalMotoristas = await Motorista.count();

    const motoristas = await Motorista.findAll({
      attributes: ['id', 'nomeCompleto', 'CPF', 'telefone', 'tipoConta'],
      order: [['nomeCompleto', 'ASC']],
      limit: 5
    });

    const testeBusca = await Motorista.findAll({
      where: { nomeCompleto: { [Op.like]: '%a%' } },
      attributes: ['id', 'nomeCompleto'],
      limit: 3
    });

    res.json({
      success: true,
      totalMotoristas,
      primeiros5: motoristas,
      testeBusca,
      usuarioLogado: {
        nome: req.session.usuario?.nomeCompleto,
        tipo: req.session.usuario?.tipoConta,
        id: req.session.usuario?.id
      }
    });
  } catch (error) {
    console.error('❌ Teste falhou:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// ✅ FUNÇÃO AUXILIAR: média consumo
function obterMediaConsumoVeiculo(veiculo, tipoCombustivel) {
  const mediasPadrao = {
    'gasolina comum': 10.0,
    'gasolina aditivada': 10.0,
    'etanol': 8.0,
    'diesel': 12.0,
    'diesel s10': 12.0,
    'gnv': 14.0,
    'flex': 9.0,
    'outros': 10.0
  };

  const tipo = String(tipoCombustivel || 'outros').toLowerCase().trim();
  let mediaVeiculo = mediasPadrao[tipo] || 10.0;

  if (!veiculo) return mediaVeiculo;

  switch (tipo) {
    case 'gasolina comum':
    case 'gasolina aditivada':
      mediaVeiculo = veiculo.autonomiaGasolina || mediasPadrao['gasolina comum'];
      break;
    case 'etanol':
      mediaVeiculo = veiculo.autonomiaEtanol || mediasPadrao.etanol;
      break;
    case 'diesel':
    case 'diesel s10':
      mediaVeiculo = veiculo.autonomiaDiesel || mediasPadrao.diesel;
      break;
    case 'gnv':
      mediaVeiculo = veiculo.autonomiaGas || mediasPadrao.gnv;
      break;
    case 'flex':
      mediaVeiculo = veiculo.autonomiaGasolina || veiculo.autonomiaEtanol || mediasPadrao.flex;
      break;
    default:
      mediaVeiculo =
        veiculo.autonomiaGasolina ||
        veiculo.autonomiaEtanol ||
        veiculo.autonomiaDiesel ||
        veiculo.autonomiaGas ||
        mediasPadrao.outros;
  }

  return parseFloat(mediaVeiculo) || 10.0;
}

// ✅ ROTA PRINCIPAL - GERAR RELATÓRIO
router.post('/gerar-relatorio', Login, async (req, res) => {
  try {
    const { mesAno, motoristaId, formato, precoCombustivel, tipoCombustivel } = req.body;

    if (!mesAno) return res.status(400).json({ error: 'Mês/Ano é obrigatório' });

    const precoCombustivelFloat = parseFloat(String(precoCombustivel).replace(',', '.'));
    if (!precoCombustivelFloat || precoCombustivelFloat <= 0) {
      return res.status(400).json({ error: 'Preço do combustível deve ser um número positivo.' });
    }

    if (!tipoCombustivel || tipoCombustivel === '') {
      return res.status(400).json({ error: 'Tipo de combustível é obrigatório.' });
    }

    const [ano, mes] = mesAno.split('-');
    const anoInt = parseInt(ano, 10);
    const mesInt = parseInt(mes, 10);

    const primeiroDiaMes = new Date(anoInt, mesInt - 1, 1);
    const ultimoDiaMes = new Date(anoInt, mesInt, 0);
    ultimoDiaMes.setHours(23, 59, 59, 999);

    // 🔍 busca estendida pra ciclos que cruzam mês
    const inicioEstendido = new Date(primeiroDiaMes);
    inicioEstendido.setDate(inicioEstendido.getDate() - 7);

    const fimEstendido = new Date(ultimoDiaMes);
    fimEstendido.setDate(fimEstendido.getDate() + 7);
    fimEstendido.setHours(23, 59, 59, 999);

    const whereChecklist = {
      [Op.or]: [
        { friday: { [Op.and]: [{ [Op.not]: null }, { [Op.between]: [inicioEstendido, fimEstendido] }] } },
        { saturday: { [Op.and]: [{ [Op.not]: null }, { [Op.between]: [inicioEstendido, fimEstendido] }] } },
        { monday: { [Op.and]: [{ [Op.not]: null }, { [Op.between]: [inicioEstendido, fimEstendido] }] } }
      ]
    };

    const todosChecklists = await Checklist.findAll({
      where: whereChecklist,
      include: [
        {
          model: Motorista,
          as: 'motorista',
          attributes: ['id', 'nomeCompleto', 'CPF', 'telefone', 'filial']
        },
        {
          model: Veiculo,
          as: 'veiculo',
          attributes: [
            'id', 'numeroPlaca', 'marcaModelo', 'cor',
            'autonomiaGasolina', 'autonomiaEtanol', 'autonomiaDiesel', 'autonomiaGas',
            'tipoCombustivel'
          ]
        }
      ],
      order: [['id', 'ASC']]
    });

    let checklistsFiltrados = todosChecklists;

    if (motoristaId && motoristaId !== 'todos') {
      checklistsFiltrados = todosChecklists.filter(c => String(c.idMotorista) === String(motoristaId));
    }

    // 🔽 agora filtra de verdade pelo mês (inicio/fim dentro do mês OU cruzando)
    checklistsFiltrados = checklistsFiltrados.filter(checklist => {
      const friday = checklist.friday ? new Date(checklist.friday) : null;
      const saturday = checklist.saturday ? new Date(checklist.saturday) : null;
      const monday = checklist.monday ? new Date(checklist.monday) : null;

      const inicioData = friday || saturday;
      const fimData = monday;

      if (inicioData && inicioData >= primeiroDiaMes && inicioData <= ultimoDiaMes) return true;
      if (fimData && fimData >= primeiroDiaMes && fimData <= ultimoDiaMes) return true;
      if (inicioData && fimData && inicioData < primeiroDiaMes && fimData > ultimoDiaMes) return true;

      return false;
    });

    if (checklistsFiltrados.length === 0) {
      return res.status(404).json({ error: 'Nenhum checklist encontrado para o período selecionado' });
    }

    const checklistIds = checklistsFiltrados.map(c => c.id);

    const [abastecimentosSexta, abastecimentosSegunda] = await Promise.all([
      Checklist.findAll({ where: { idChecklist: { [Op.in]: checklistIds } } }),
      Checklist.findAll({ where: { idChecklist: { [Op.in]: checklistIds } } })
    ]);

    const dadosRelatorio = processarDadosComMediaAutomatica(
      checklistsFiltrados,
      abastecimentosSexta,
      abastecimentosSegunda,
      precoCombustivelFloat,
      tipoCombustivel,
      primeiroDiaMes,
      ultimoDiaMes
    );

    const completos = dadosRelatorio.filter(item => item.isCompleto);
    const parciais = dadosRelatorio.filter(item => item.isParcial);

    const totalKmRodadosReport = dadosRelatorio.reduce((acc, item) => acc + item.kmRodadosFimDeSemana, 0);
    const totalLitrosAbastecidosReport = dadosRelatorio.reduce((acc, item) => acc + item.totalLitrosAbastecidos, 0);

    const overallConsumoMedioReport =
      (totalLitrosAbastecidosReport > 0 && totalKmRodadosReport > 0)
        ? totalKmRodadosReport / totalLitrosAbastecidosReport
        : 0;

    const totalCustoCalculadoReport = dadosRelatorio.reduce((acc, item) => acc + item.custoTotalCalculado, 0);

    const mediaConsumoPadraoGeral =
      dadosRelatorio.length > 0
        ? dadosRelatorio.reduce((acc, item) => acc + item.mediaConsumoPadrao, 0) / dadosRelatorio.length
        : 10.0;

    switch (formato) {
      case 'pdf':
        return await gerarPDFSeguro(
          res,
          dadosRelatorio,
          mesAno,
          precoCombustivelFloat,
          tipoCombustivel,
          totalKmRodadosReport,
          totalLitrosAbastecidosReport,
          overallConsumoMedioReport,
          totalCustoCalculadoReport,
          mediaConsumoPadraoGeral
        );
      case 'excel':
        return await gerarExcelSeguro(
          res,
          dadosRelatorio,
          mesAno,
          precoCombustivelFloat,
          tipoCombustivel,
          totalKmRodadosReport,
          totalLitrosAbastecidosReport,
          overallConsumoMedioReport,
          totalCustoCalculadoReport,
          mediaConsumoPadraoGeral
        );
      case 'visualizar':
        return res.render('relatorio-view', {
          dados: dadosRelatorio,
          mesAno,
          precoCombustivel: precoCombustivelFloat,
          tipoCombustivel,
          mediaConsumoPadrao: mediaConsumoPadraoGeral,
          totalRegistros: dadosRelatorio.length,
          totalCompletos: completos.length,
          totalParciais: parciais.length,
          totalDesconto: totalCustoCalculadoReport,
          totalKmRodadosReport,
          totalLitrosAbastecidosReport,
          overallConsumoMedioReport
        });
      default:
        return res.status(400).json({ error: 'Formato inválido' });
    }
  } catch (error) {
    console.error('❌ Erro ao gerar relatório:', error);
    res.status(500).json({
      error: 'Erro interno do servidor',
      details: error.message
    });
  }
});

// ✅ PROCESSAMENTO
function processarDadosComMediaAutomatica(
  checklists,
  abastecimentosSexta,
  abastecimentosSegunda,
  precoCombustivel,
  tipoCombustivel,
  primeiroDiaMes,
  ultimoDiaMes
) {
  const mapAbastSexta = {};
  const mapAbastSegunda = {};

  abastecimentosSexta.forEach(abast => { mapAbastSexta[abast.idChecklist] = abast; });
  abastecimentosSegunda.forEach(abast => { mapAbastSegunda[abast.idChecklist] = abast; });

  return checklists.map(checklist => {
    const abastSexta = mapAbastSexta[checklist.id] || null;
    const abastSegunda = mapAbastSegunda[checklist.id] || null;

    const friday = checklist.friday ? new Date(checklist.friday) : null;
    const saturday = checklist.saturday ? new Date(checklist.saturday) : null;
    const monday = checklist.monday ? new Date(checklist.monday) : null;

    const inicioData = friday || saturday;
    const fimData = monday;

    let pertenceAoPeriodo = false;
    let motivoPertencimento = '';

    if (inicioData && inicioData >= primeiroDiaMes && inicioData <= ultimoDiaMes) {
      pertenceAoPeriodo = true;
      motivoPertencimento = 'Início no período';
    } else if (fimData && fimData >= primeiroDiaMes && fimData <= ultimoDiaMes) {
      pertenceAoPeriodo = true;
      motivoPertencimento = 'Fim no período';
    } else if (inicioData && fimData && inicioData < primeiroDiaMes && fimData > ultimoDiaMes) {
      pertenceAoPeriodo = true;
      motivoPertencimento = 'Cruza todo o período';
    }

    const temInicio = !!inicioData;
    const temFim = !!fimData;
    const temAbastInicio = !!abastSexta;
    const temAbastFim = !!abastSegunda;

    const isCompleto = temInicio && temFim && temAbastInicio && temAbastFim && pertenceAoPeriodo;
    const isParcial =
      pertenceAoPeriodo &&
      ((temInicio && !temFim) || (!temInicio && temFim) || (temInicio && temFim && (!temAbastInicio || !temAbastFim)));

    const mediaConsumoPadrao = obterMediaConsumoVeiculo(checklist.veiculo, tipoCombustivel);

    const kmInicial = abastSexta ? (parseFloat(abastSexta.kilometragem) || 0) : 0;

    // ✅ CORREÇÃO: segunda prefere kmAtual
    const kmFinal = abastSegunda
      ? (parseFloat(abastSegunda.kmAtual) || parseFloat(abastSegunda.kilometragem) || 0)
      : 0;

    const kmRodadosFimDeSemana = (isCompleto && kmFinal > kmInicial) ? (kmFinal - kmInicial) : 0;

    // ✅ AGORA usa valorTotal (que você passou a gravar)
    const valorSexta = abastSexta?.valorTotal != null ? (parseFloat(abastSexta.valorTotal) || 0) : 0;
    const valorSegunda = abastSegunda?.valorTotal != null ? (parseFloat(abastSegunda.valorTotal) || 0) : 0;
    const totalCombustivelGasto = valorSexta + valorSegunda;

    const litrosAbastecidosSexta = (valorSexta > 0 && precoCombustivel > 0) ? valorSexta / precoCombustivel : 0;
    const litrosAbastecidosSegunda = (valorSegunda > 0 && precoCombustivel > 0) ? valorSegunda / precoCombustivel : 0;
    const totalLitrosAbastecidos = litrosAbastecidosSexta + litrosAbastecidosSegunda;

    const consumoMedioKmPorLitro =
      (totalLitrosAbastecidos > 0 && kmRodadosFimDeSemana > 0)
        ? kmRodadosFimDeSemana / totalLitrosAbastecidos
        : 0;

    const litrosEsperados = (kmRodadosFimDeSemana > 0 && mediaConsumoPadrao > 0)
      ? (kmRodadosFimDeSemana / mediaConsumoPadrao)
      : 0;

    const custoTotalCalculado = litrosEsperados * precoCombustivel;

    let performanceConsumo = 'N/A';
    let performanceIcon = '';
    let performanceColor = '';

    if (isCompleto && consumoMedioKmPorLitro > 0 && mediaConsumoPadrao > 0) {
      const diferenca = consumoMedioKmPorLitro - mediaConsumoPadrao;
      const percentual = (diferenca / mediaConsumoPadrao) * 100;

      if (percentual >= 0) {
        performanceConsumo = `+${percentual.toFixed(1)}% (melhor)`;
        performanceIcon = 'fas fa-arrow-up';
        performanceColor = 'text-green-600';
      } else {
        performanceConsumo = `${percentual.toFixed(1)}% (pior)`;
        performanceIcon = 'fas fa-arrow-down';
        performanceColor = 'text-red-600';
      }
    }

    const formatarData = (data) => {
      if (!data) return '-';
      return new Date(data).toLocaleDateString('pt-BR');
    };

    const tipoInicio = friday ? 'Sexta-feira' : saturday ? 'Sábado' : '-';

    return {
      id: checklist.id,
      motorista: checklist.motorista?.nomeCompleto || 'N/A',
      cpf: checklist.motorista?.CPF || 'N/A',
      telefone: checklist.motorista?.telefone || 'N/A',
      filial: checklist.motorista?.filial || 'N/A',
      veiculo: `${checklist.veiculo?.marcaModelo || 'N/A'} (${checklist.veiculo?.numeroPlaca || 'N/A'})`,
      cor: checklist.veiculo?.cor || 'N/A',

      dataInicio: formatarData(inicioData),
      tipoInicio,
      dataFim: formatarData(monday),

      kmInicial,
      kmFinal,
      kmRodadosFimDeSemana,

      valorCombustivelSexta: valorSexta,
      valorCombustivelSegunda: valorSegunda,
      totalCombustivelGasto,

      precoCombustivelRelatorio: precoCombustivel,
      tipoCombustivelRelatorio: tipoCombustivel,

      mediaConsumoPadrao,
      litrosEsperados,
      custoTotalCalculado,

      totalLitrosAbastecidos,
      consumoMedioKmPorLitro,

      performanceConsumo,
      performanceIcon,
      performanceColor,

      statusGeral: isCompleto ? 'Completo' : isParcial ? 'Parcial' : 'Incompleto',
      checklistCompleto: isCompleto,
      isParcial,
      isCompleto,

      temChecklist: temAbastInicio,
      temChecklist: temAbastFim,

      pertenceAoPeriodo,
      motivoPertencimento,

      observacoes: [abastSexta?.observacao, abastSegunda?.observacao].filter(Boolean).join('; ') || 'Nenhuma observação'
    };
  });
}

// ==============================
// PDF / EXCEL / HTML (mantive do seu código)
// ==============================

async function gerarPDFSeguro(res, dados, mesAno, precoCombustivel, tipoCombustivel, totalKmRodadosReport, totalLitrosAbastecidosReport, overallConsumoMedioReport, totalCustoCalculadoReport, mediaConsumoPadraoGeral) {
  try {
    let PDFDocument;
    try {
      PDFDocument = require('pdfkit');
    } catch (error) {
      throw new Error('PDFKit não está instalado. Execute: npm install pdfkit');
    }

    const doc = new PDFDocument({
      layout: 'landscape',
      margin: 50
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=relatorio-${mesAno}.pdf`);
    doc.pipe(res);

    doc.fontSize(16).text('Relatório Mensal de Checklists', 50, 50);
    doc.fontSize(12).text(`Período: ${mesAno}`, 50, 75);
    doc.fontSize(10).text(`Preço Combustível: R$ ${precoCombustivel.toFixed(2)} (${tipoCombustivel})`, 50, 90);
    doc.fontSize(10).text(`Média Padrão Geral: ${mediaConsumoPadraoGeral.toFixed(2)} Km/L`, 50, 105);
    doc.fontSize(10).text(`Gerado em: ${new Date().toLocaleString('pt-BR')}`, 50, 120);

    const totalCompletos = dados.filter(d => d.isCompleto).length;
    const totalParciais = dados.filter(d => d.isParcial).length;

    doc.text(`Total: ${dados.length} | Completos: ${totalCompletos} | Parciais: ${totalParciais}`, 50, 140);
    doc.text(`KM Total: ${totalKmRodadosReport.toFixed(2)} km | Litros: ${totalLitrosAbastecidosReport.toFixed(2)} L | Média Geral: ${overallConsumoMedioReport.toFixed(2)} Km/L`, 50, 155);
    doc.text(`Custo Total Calculado: R$ ${totalCustoCalculadoReport.toFixed(2)}`, 50, 170);

    let y = 195;
    doc.fontSize(7).font('Helvetica-Bold');
    doc.text('Motorista', 20, y, { width: 70 });
    doc.text('Veículo', 95, y, { width: 80 });
    doc.text('Status', 180, y, { width: 50 });
    doc.text('KM Rodados', 235, y, { width: 50 });
    doc.text('Média Veículo', 290, y, { width: 55 });
    doc.text('Consumo Real', 350, y, { width: 55 });
    doc.text('Performance', 410, y, { width: 60 });
    doc.text('Custo Calc.', 475, y, { width: 50 });
    doc.text('Valor Gasto', 530, y, { width: 55 });
    doc.text('Observações', 590, y, { width: 150 });
    doc.font('Helvetica');
    y += 15;

    dados.forEach((item) => {
      if (y > doc.page.height - 70) {
        doc.addPage();
        y = 50;
        doc.fontSize(7).font('Helvetica-Bold');
        doc.text('Motorista', 20, y, { width: 70 });
        doc.text('Veículo', 95, y, { width: 80 });
        doc.text('Status', 180, y, { width: 50 });
        doc.text('KM Rodados', 235, y, { width: 50 });
        doc.text('Média Veículo', 290, y, { width: 55 });
        doc.text('Consumo Real', 350, y, { width: 55 });
        doc.text('Performance', 410, y, { width: 60 });
        doc.text('Custo Calc.', 475, y, { width: 50 });
        doc.text('Valor Gasto', 530, y, { width: 55 });
        doc.text('Observações', 590, y, { width: 150 });
        doc.font('Helvetica');
        y += 15;
      }

      doc.fontSize(6);
      doc.text(item.motorista, 20, y, { width: 70 });
      doc.text(item.veiculo, 95, y, { width: 80 });
      doc.text(item.statusGeral, 180, y, { width: 50 });
      doc.text(item.kmRodadosFimDeSemana.toFixed(2), 235, y, { width: 50 });
      doc.text(`${item.mediaConsumoPadrao.toFixed(1)} Km/L`, 290, y, { width: 55 });
      doc.text(`${item.consumoMedioKmPorLitro.toFixed(1)} Km/L`, 350, y, { width: 55 });
      doc.text(item.performanceConsumo, 410, y, { width: 60 });
      doc.text(`R$ ${item.custoTotalCalculado.toFixed(2)}`, 475, y, { width: 50 });
      doc.text(`R$ ${item.totalCombustivelGasto.toFixed(2)}`, 530, y, { width: 55 });
      doc.text(item.observacoes.substring(0, 30) + (item.observacoes.length > 30 ? '...' : ''), 590, y, { width: 150 });
      y += 10;
    });

    doc.end();
  } catch (error) {
    console.error('❌ Erro ao gerar PDF:', error.message);
    const html = gerarHTMLSimples(dados, mesAno, precoCombustivel, tipoCombustivel, totalKmRodadosReport, totalLitrosAbastecidosReport, overallConsumoMedioReport, totalCustoCalculadoReport, mediaConsumoPadraoGeral);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename=relatorio-${mesAno}.html`);
    res.send(html);
  }
}

async function gerarExcelSeguro(res, dados, mesAno, precoCombustivel, tipoCombustivel, totalKmRodadosReport, totalLitrosAbastecidosReport, overallConsumoMedioReport, totalCustoCalculadoReport, mediaConsumoPadraoGeral) {
  try {
    let XLSX;
    try {
      XLSX = require('xlsx');
    } catch (error) {
      throw new Error('XLSX não está instalado. Execute: npm install xlsx');
    }

    const infoRow = [
      ['Relatório Mensal de Checklists'],
      [`Período: ${mesAno}`],
      [`Preço Combustível: R$ ${precoCombustivel.toFixed(2)} (${tipoCombustivel})`],
      [`Média Padrão Geral: ${mediaConsumoPadraoGeral.toFixed(2)} Km/L`],
      [`Gerado em: ${new Date().toLocaleString('pt-BR')}`],
      [],
      ['Resumo Geral:'],
      [`Total Registros: ${dados.length}`],
      [`Checklists Completos: ${dados.filter(d => d.isCompleto).length}`],
      [`Checklists Parciais: ${dados.filter(d => d.isParcial).length}`],
      [`KM Rodados Total: ${totalKmRodadosReport.toFixed(2)} km`],
      [`Litros Consumidos Total: ${totalLitrosAbastecidosReport.toFixed(2)} L`],
      [`Média de Consumo Geral: ${overallConsumoMedioReport.toFixed(2)} Km/L`],
      [`Custo Total Calculado: R$ ${totalCustoCalculadoReport.toFixed(2)}`],
      []
    ];

    const dadosExcel = dados.map((item, index) => ({
      'Nº': index + 1,
      'Motorista': item.motorista,
      'CPF': item.cpf,
      'Telefone': item.telefone,
      'Filial': item.filial,
      'Veículo': item.veiculo,
      'Cor': item.cor,
      'Status Geral': item.statusGeral,
      'Data Início': item.dataInicio,
      'Tipo Início': item.tipoInicio,
      'Data Fim': item.dataFim,
      'KM Inicial': item.kmInicial.toFixed(2),
      'KM Final': item.kmFinal.toFixed(2),
      'KM Rodados': item.kmRodadosFimDeSemana.toFixed(2),
      'Média Veículo (Km/L)': item.mediaConsumoPadrao.toFixed(2),
      'Litros Esperados': item.litrosEsperados.toFixed(2),
      'Litros Abastecidos': item.totalLitrosAbastecidos.toFixed(2),
      'Consumo Real (Km/L)': item.consumoMedioKmPorLitro.toFixed(2),
      'Performance': item.performanceConsumo,
      'Valor Sexta (R$)': item.valorCombustivelSexta.toFixed(2),
      'Valor Segunda (R$)': item.valorCombustivelSegunda.toFixed(2),
      'Total Gasto (R$)': item.totalCombustivelGasto.toFixed(2),
      'Preço Combustível (R$)': item.precoCombustivelRelatorio.toFixed(2),
      'Tipo Combustível': item.tipoCombustivelRelatorio,
      'Custo Calculado (R$)': item.custoTotalCalculado.toFixed(2),
      'Motivo Pertencimento': item.motivoPertencimento,
      'Observações': item.observacoes
    }));

    const ws = XLSX.utils.aoa_to_sheet(infoRow);
    XLSX.utils.sheet_add_json(ws, dadosExcel, { origin: -1, skipHeader: false });

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Relatório');

    const buffer = XLSX.write(wb, { bookType: 'xlsx', type: 'buffer' });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=relatorio-${mesAno}.xlsx`);
    res.send(buffer);
  } catch (error) {
    console.error('❌ Erro ao gerar Excel:', error.message);

    const csvHeader = 'Motorista,Veículo,Status,KM Rodados,Média Veículo,Consumo Real,Performance,Custo Calculado,Total Gasto\n';
    const csvData = dados.map(item =>
      `"${item.motorista}","${item.veiculo}","${item.statusGeral}",${item.kmRodadosFimDeSemana.toFixed(2)},${item.mediaConsumoPadrao.toFixed(2)},${item.consumoMedioKmPorLitro.toFixed(2)},"${item.performanceConsumo}",${item.custoTotalCalculado.toFixed(2)},${item.totalCombustivelGasto.toFixed(2)}`
    ).join('\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename=relatorio-${mesAno}.csv`);
    res.send(csvHeader + csvData);
  }
}

function gerarHTMLSimples(dados, mesAno, precoCombustivel, tipoCombustivel, totalKmRodadosReport, totalLitrosAbastecidosReport, overallConsumoMedioReport, totalCustoCalculadoReport, mediaConsumoPadraoGeral) {
  const [ano, mes] = mesAno.split('-');
  const dataRef = new Date(parseInt(ano), parseInt(mes) - 1, 1);
  const mesNome = dataRef.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });

  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="UTF-8">
    <title>Relatório ${mesNome}</title>
    <style>
      body { font-family: Arial, sans-serif; margin: 20px; }
      h1 { color: #2563eb; text-align: center; }
      h2 { text-align: center; margin-bottom: 10px; }
      p { text-align: center; margin-bottom: 5px; font-size: 0.9em; }
      table { width: 100%; border-collapse: collapse; margin-top: 20px; font-size: 12px; }
      th, td { border: 1px solid #ddd; padding: 6px; text-align: left; }
      th { background-color: #f2f2f2; }
      .center { text-align: center; }
      .currency { text-align: right; }
      .summary { margin-top: 15px; padding: 10px; background-color: #e0f2f7; border-radius: 5px; }
    </style>
  </head>
  <body>
    <h1>Relatório Mensal de Checklists</h1>
    <h2>${mesNome}</h2>
    <p>Preço Combustível: R$ ${precoCombustivel.toFixed(2)} (${tipoCombustivel})</p>
    <p>Média Padrão Geral: ${mediaConsumoPadraoGeral.toFixed(2)} Km/L</p>
    <p>Gerado em: ${new Date().toLocaleString('pt-BR')}</p>

    <div class="summary">
      <h3>Resumo Geral:</h3>
      <p>Total: ${dados.length} | Completos: ${dados.filter(d => d.isCompleto).length} | Parciais: ${dados.filter(d => d.isParcial).length}</p>
      <p>KM Total: ${totalKmRodadosReport.toFixed(2)} km | Litros: ${totalLitrosAbastecidosReport.toFixed(2)} L | Média Geral: ${overallConsumoMedioReport.toFixed(2)} Km/L</p>
      <p>Custo Total Calculado: R$ ${totalCustoCalculadoReport.toFixed(2)}</p>
    </div>

    <table>
      <thead>
        <tr>
          <th>Motorista</th>
          <th>Veículo</th>
          <th>Status</th>
          <th>KM Rodados</th>
          <th>Média Veículo</th>
          <th>Consumo Real</th>
          <th>Performance</th>
          <th>Custo Calculado</th>
          <th>Total Gasto</th>
          <th>Observações</th>
        </tr>
      </thead>
      <tbody>
        ${dados.map(item => `
          <tr>
            <td>${item.motorista}</td>
            <td>${item.veiculo}</td>
            <td>${item.statusGeral}</td>
            <td class="center">${item.kmRodadosFimDeSemana.toFixed(2)}</td>
            <td class="center">${item.mediaConsumoPadrao.toFixed(2)} Km/L</td>
            <td class="center">${item.consumoMedioKmPorLitro.toFixed(2)} Km/L</td>
            <td class="center">${item.performanceConsumo}</td>
            <td class="currency">R$ ${item.custoTotalCalculado.toFixed(2)}</td>
            <td class="currency">R$ ${item.totalCombustivelGasto.toFixed(2)}</td>
            <td>${item.observacoes}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  </body>
  </html>
  `;
}

module.exports = router;
