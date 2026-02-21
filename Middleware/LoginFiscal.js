function VerificaFiscal(req, res, next) {
  if (!req.session.loggedIn || !req.session.usuario) {
    return res.render("login", {
      message: { error: "Faça login para acessar essa página." }
    });
  }

  if (req.session.usuario.tipoConta !== "F") {
    return res.status(403).render("login", { 
      message: { error: "Acesso permitido apenas para fiscais." } 
    });
  }

  next();
}

module.exports = VerificaFiscal;
