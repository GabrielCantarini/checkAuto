function VerificaMotorista(req, res, next) {
  if (!req.session.loggedIn || !req.session.usuario) {
    return res.render("login", { // ✅ Usar mesmo template
      message: { error: "Faça login para acessar essa página." }
    });
  }

  if (req.session.usuario.tipoConta !== "M") {
    return res.status(403).render("login", { 
      message: { error: "Acesso permitido apenas para motoristas." } 
    });
  }

  next();
}

module.exports = VerificaMotorista;