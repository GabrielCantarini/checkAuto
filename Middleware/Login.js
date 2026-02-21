function VerificaUsuarioLogado(req, res, next) {
  if (!req.session.loggedIn || !req.session.usuario) {
    return res.render("login", {
      message: { error: "Você precisa estar logado para acessar essa página." }
    });
  }

  return next();
}

module.exports = VerificaUsuarioLogado;
