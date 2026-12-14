/// Corrige o e-mail do usuário gestor do tenant Hospital Home, digitado com um
/// "m" extra no final: marcelo@hospitalhome.com.brm -> marcelo@hospitalhome.com.br
/// Idempotente: se nenhum usuário corresponder, não faz nada (no-op em base vazia).
migrate(
  (app) => {
    const wrongEmail = 'marcelo@hospitalhome.com.brm'
    const rightEmail = 'marcelo@hospitalhome.com.br'

    const records = app.findRecordsByFilter('users', "email = '" + wrongEmail + "'", '', 1, 0)
    if (records.length === 0) {
      console.log('0047: nenhum usuário com e-mail ' + wrongEmail + ' — no-op')
      return
    }

    const record = records[0]
    record.setEmail(rightEmail)
    // Preserva o status de verificação atual do registro
    record.setVerified(record.getBool('verified'))
    app.save(record)
    console.log(
      '0047: e-mail corrigido para ' + rightEmail + ' (usuário ' + record.getString('id') + ')',
    )
  },
  (app) => {
    // down: restaura o e-mail anterior, se o e-mail corrigido existir
    const records = app.findRecordsByFilter(
      'users',
      "email = 'marcelo@hospitalhome.com.br'",
      '',
      1,
      0,
    )
    if (records.length === 0) {
      return
    }
    const record = records[0]
    record.setEmail('marcelo@hospitalhome.com.brm')
    record.setVerified(record.getBool('verified'))
    app.save(record)
  },
)
