const express   = require('express');
const router    = express.Router();
const Motorista = require('../Models/Motorista');
const DiaSemana = require('../Models/DiaSemana');

const DIAS = ['domingo','segunda','terca','quarta','quinta','sexta','sabado'];

const DIAS_LABELS = {
  domingo: 'Domingo',
  segunda: 'Segunda',
  terca:   'Terça',
  quarta:  'Quarta',
  quinta:  'Quinta',
  sexta:   'Sexta',
  sabado:  'Sábado',
};

// ─────────────────────────────────────────────
// GET /permissoes-dias → lista todos motoristas
// ─────────────────────────────────────────────
router.get('/permissoes-dias', async (req, res) => {
  try {
    const [motoristas, diasemanaRows] = await Promise.all([
      Motorista.findAll({
        attributes: ['id','nomeCompleto','filial','cargo','tipoConta'],
        order: [['nomeCompleto','ASC']],
      }),
      DiaSemana.findAll(),
    ]);

    const diasemanaMap = {};
    for (const row of diasemanaRows) {
      diasemanaMap[row.idMotorista] = row;
    }

    return res.render('diasemana-lista', {
      motoristas,
      diasemanaMap,
      DIAS,
      DIAS_LABELS,
    });

  } catch (err) {
    console.error('❌ permissoes-dias:', err);
    return res.status(500).send('Erro ao carregar permissões.');
  }
});

// ─────────────────────────────────────────────
// GET /diasemana/editar/:idMotorista → formulário
// ─────────────────────────────────────────────
router.get('/diasemana/editar/:idMotorista', async (req, res) => {
  try {
    // ✅ parseInt — evita mismatch de tipo com o banco
    const idMotorista = parseInt(req.params.idMotorista, 10);
    if (isNaN(idMotorista)) return res.status(400).send('ID inválido.');

    const [motorista, diasemana] = await Promise.all([
      Motorista.findOne({ where: { id: idMotorista } }),
      DiaSemana.findOne({ where: { idMotorista } }),
    ]);

    if (!motorista) return res.status(404).send('Motorista não encontrado.');

    return res.render('diasemana-editar', {
      motorista,
      diasemana,   // null se ainda não tem config — EJS já trata com !!
      DIAS,
      DIAS_LABELS,
    });

  } catch (err) {
    console.error('❌ diasemana/editar:', err);
    return res.status(500).send('Erro ao carregar formulário.');
  }
});

// ─────────────────────────────────────────────
// POST /diasemana/salvar/:idMotorista → upsert
// ─────────────────────────────────────────────
router.post('/diasemana/salvar/:idMotorista', async (req, res) => {
  try {
    // ✅ parseInt — garante tipo correto para query e insert
    const idMotorista = parseInt(req.params.idMotorista, 10);
    if (isNaN(idMotorista)) return res.status(400).send('ID inválido.');

    const motorista = await Motorista.findOne({ where: { id: idMotorista } });
    if (!motorista) return res.status(404).send('Motorista não encontrado.');

    // ✅ Lê cada checkbox — 'on' se marcado, undefined se não marcado
    const data = {};
    for (const dia of DIAS) {
      data[dia] = req.body[dia] === 'on' ? true : false;
    }

    console.log(`💾 Salvando DiaSemana para motorista ${idMotorista}:`, data);

    // ✅ Upsert manual — findOne + update ou create
    const existing = await DiaSemana.findOne({ where: { idMotorista } });

    if (existing) {
      await existing.update(data);
      console.log(`✅ DiaSemana atualizado — id: ${existing.id}`);
    } else {
      const novo = await DiaSemana.create({ idMotorista, ...data });
      console.log(`✅ DiaSemana criado — id: ${novo.id}`);
    }

    return res.redirect('/permissoes-dias');

  } catch (err) {
    console.error('❌ diasemana/salvar:', err);
    return res.status(500).send('Erro ao salvar permissões: ' + err.message);
  }
});

module.exports = router;