const express   = require('express');
const router    = express.Router();
const Motorista = require('../Models/Motorista');
const DiaSemana = require('../Models/DiaSemana');
const { Op }    = require('sequelize');

const DIAS = ['domingo','segunda','terca','quarta','quinta','sexta','sabado'];

const DIAS_LABELS = {
  domingo: 'Dom',
  segunda: 'Seg',
  terca:   'Ter',
  quarta:  'Qua',
  quinta:  'Qui',
  sexta:   'Sex',
  sabado:  'Sáb',
};

// Helper: monta query string preservando search
function buildPermissoesDiasRedirect(search) {
  const s = (search || '').trim();
  return s ? `/permissoes-dias?search=${encodeURIComponent(s)}` : '/permissoes-dias';
}

// ─────────────────────────────────────────────
// GET /permissoes-dias → lista + duas abas no EJS (com busca)
// ─────────────────────────────────────────────
router.get('/permissoes-dias', async (req, res) => {
  try {
    const search = (req.query.search || '').trim();

    const filters = { search }; // ✅ sempre existe

    // ✅ filtro de busca
    const whereMotoristas = {};
    if (search) {
      whereMotoristas[Op.or] = [
        { nomeCompleto: { [Op.like]: `%${search}%` } },
        { filial:       { [Op.like]: `%${search}%` } },
        { cargo:        { [Op.like]: `%${search}%` } },
      ];
    }

    // ✅ total de motoristas SEM filtro (aba todos)
    const totalMotoristas = await Motorista.count();

    // ✅ motoristas filtrados (aba individual)
    const motoristas = await Motorista.findAll({
      where: whereMotoristas,
      attributes: ['id','nomeCompleto','filial','cargo','tipoConta'],
      order: [['nomeCompleto','ASC']],
    });

    // ✅ busca permissões apenas dos motoristas filtrados
    const idsFiltrados = motoristas.map(m => m.id);

    const diasemanaRows = idsFiltrados.length
      ? await DiaSemana.findAll({
          where: { idMotorista: { [Op.in]: idsFiltrados } }
        })
      : [];

    // ✅ map para lookup rápido
    const diasemanaMap = {};
    for (const row of diasemanaRows) {
      diasemanaMap[row.idMotorista] = row;
    }

    return res.render('diasemana-lista', {
      motoristas,
      diasemanaMap,
      DIAS,
      DIAS_LABELS,
      totalMotoristas,     // ✅ sempre existe
      filters,             // ✅ sempre existe
    });

  } catch (err) {
    console.error('❌ permissoes-dias:', err);
    return res.status(500).send('Erro: ' + err.message);
  }
});

// ─────────────────────────────────────────────
// GET /diasemana/editar/:idMotorista → formulário individual
// ─────────────────────────────────────────────
router.get('/diasemana/editar/:idMotorista', async (req, res) => {
  try {
    const idMotorista = parseInt(req.params.idMotorista, 10);
    if (isNaN(idMotorista)) return res.status(400).send('ID inválido.');

    const [motorista, diasemana] = await Promise.all([
      Motorista.findOne({ where: { id: idMotorista } }),
      DiaSemana.findOne({ where: { idMotorista } }),
    ]);

    if (!motorista) return res.status(404).send('Motorista não encontrado.');

    return res.render('diasemana-editar', {
      motorista,
      diasemana,
      DIAS,
      DIAS_LABELS,
    });

  } catch (err) {
    console.error('❌ diasemana/editar:', err);
    return res.status(500).send('Erro: ' + err.message);
  }
});

// ─────────────────────────────────────────────
// POST /diasemana/salvar/:idMotorista → upsert individual
// ─────────────────────────────────────────────
router.post('/diasemana/salvar/:idMotorista', async (req, res) => {
  try {
    const idMotorista = parseInt(req.params.idMotorista, 10);
    if (isNaN(idMotorista)) return res.status(400).send('ID inválido.');

    const motorista = await Motorista.findOne({ where: { id: idMotorista } });
    if (!motorista) return res.status(404).send('Motorista não encontrado.');

    const data = {};
    for (const dia of DIAS) {
      data[dia] = req.body[dia] === 'on';
    }

    const existing = await DiaSemana.findOne({ where: { idMotorista } });
    if (existing) {
      await existing.update(data);
    } else {
      await DiaSemana.create({ idMotorista, ...data });
    }

    // ✅ preserva search ao voltar (se vier no form)
    const backSearch = (req.body.search || req.query.search || '').trim();
    return res.redirect(buildPermissoesDiasRedirect(backSearch));

  } catch (err) {
    console.error('❌ diasemana/salvar:', err);
    return res.status(500).send('Erro: ' + err.message);
  }
});

// ─────────────────────────────────────────────
// POST /diasemana/salvar-todos → aplica para TODOS
// ─────────────────────────────────────────────
router.post('/diasemana/salvar-todos', async (req, res) => {
  try {
    const data = {};
    for (const dia of DIAS) {
      data[dia] = req.body[dia] === 'on';
    }

    const motoristas = await Motorista.findAll({ attributes: ['id'] });

    await Promise.all(
      motoristas.map(async (m) => {
        const existing = await DiaSemana.findOne({ where: { idMotorista: m.id } });
        if (existing) return existing.update(data);
        return DiaSemana.create({ idMotorista: m.id, ...data });
      })
    );

    // ✅ volta pro /permissoes-dias (limpo)
    return res.redirect('/permissoes-dias');

  } catch (err) {
    console.error('❌ diasemana/salvar-todos:', err);
    return res.status(500).send('Erro: ' + err.message);
  }
});

module.exports = router;