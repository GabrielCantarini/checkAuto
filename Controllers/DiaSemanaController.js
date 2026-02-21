const express   = require('express');
const router    = express.Router();
const Motorista = require('../Models/Motorista');
const DiaSemana = require('../Models/DiaSemana');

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

// ─────────────────────────────────────────────
// GET /permissoes-dias → lista + duas abas no EJS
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

    console.log(`💾 Salvando motorista ${idMotorista}:`, data);

    const existing = await DiaSemana.findOne({ where: { idMotorista } });
    if (existing) {
      await existing.update(data);
      console.log(`✅ Atualizado id: ${existing.id}`);
    } else {
      const novo = await DiaSemana.create({ idMotorista, ...data });
      console.log(`✅ Criado id: ${novo.id}`);
    }

    return res.redirect('/permissoes-dias');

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

    console.log('💾 Salvando para TODOS:', data);

    const motoristas = await Motorista.findAll({ attributes: ['id'] });

    // Para cada motorista: atualiza se existe, cria se não existe
    await Promise.all(
      motoristas.map(async (m) => {
        const existing = await DiaSemana.findOne({ where: { idMotorista: m.id } });
        if (existing) {
          return existing.update(data);
        } else {
          return DiaSemana.create({ idMotorista: m.id, ...data });
        }
      })
    );

    console.log(`✅ ${motoristas.length} motoristas atualizados`);
    return res.redirect('/permissoes-dias');

  } catch (err) {
    console.error('❌ diasemana/salvar-todos:', err);
    return res.status(500).send('Erro: ' + err.message);
  }
});

module.exports = router;