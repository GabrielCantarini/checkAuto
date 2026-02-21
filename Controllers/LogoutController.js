const express = require('express');
const router = express.Router();

router.get('/logout', (req, res) => {
  try {
    req.session.destroy(err => {
      if (err) {
        return res.render('painel', { message: { error: 'Erro ao encerrar a sessão' }, daysOfWeek: [], eventsByDay: [] });
      }
      res.redirect('/');
    });
  } catch (error) {
    console.error('Erro inesperado no logout:', error);
    res.redirect('/');
  }
});

router.post('/logout', (req, res) => {
  try {
    req.session.destroy(err => {
      if (err) {
        return res.render('painel', { message: { error: 'Erro ao encerrar a sessão' }, daysOfWeek: [], eventsByDay: [] });
      }
      res.redirect('/');
    });
  } catch (error) {
    console.error('Erro inesperado no logout:', error);
    res.redirect('/');
  }
});


module.exports = router;