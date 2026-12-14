// Recuperação de acesso por e-mail com SENHA PROVISÓRIA (Nuvvo).
//
// POST /backend/v1/forgot-password  { email }
// - Se o e-mail NÃO estiver cadastrado: NADA é enviado e a resposta é neutra
//   (não revela se o e-mail existe ou não).
// - Se o e-mail existir: gera uma senha provisória, marca a conta como
//   "precisa trocar senha" (needs_password_reset) e envia um e-mail simples
//   em português com a senha provisória e a instrução de troca.
// - Ao logar com a senha provisória, o frontend direciona direto para a
//   página de troca de senha (/admin/reset-password) via ProtectedRoute.

routerAdd('POST', '/backend/v1/forgot-password', (e) => {
  // Toda constante/função fica INLINE no corpo do callback: a JSVM do
  // PocketBase executa callbacks em um pool separado, onde declarações de
  // nível superior do arquivo NÃO são acessíveis (Hook scoping error).
  const TEMP_PASSWORD_LENGTH = 10

  const body = e.requestInfo().body || {}
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  if (!email) return e.badRequestError('Informe um e-mail válido')

  let user
  try {
    user = $app.findAuthRecordByEmail('users', email)
  } catch (_) {
    // E-mail inexistente: resposta neutra, nada é enviado
    return e.json(200, {
      message: 'Se o e-mail estiver cadastrado, você receberá a senha provisória.',
    })
  }

  // Gera a senha provisória (letras + dígitos, sem caracteres ambíguos)
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'
  let tempPass = ''
  for (let i = 0; i < TEMP_PASSWORD_LENGTH; i++) {
    tempPass += alphabet.charAt($security.randomInt(0, alphabet.length - 1))
  }
  // Garante os requisitos mínimos de complexidade do PocketBase
  tempPass += 'Aa1'

  user.setPassword(tempPass)
  user.set('needs_password_reset', true)
  try {
    $app.save(user)
  } catch (err) {
    return e.badRequestError('Não foi possível gerar a senha provisória: ' + err.message)
  }

  // Envia o e-mail transacional com a senha provisória (mailer do PocketBase).
  // Uma falha no envio não deve deixar a resposta vagar — informa o erro.
  const companyName = 'Nuvvo'
  const html = [
    '<p>Olá,</p>',
    '<p>Recebemos um pedido de recuperação de acesso ao painel do ' + companyName + '.</p>',
    '<p>Sua senha provisória é:</p>',
    '<p style="font-size:20px;font-weight:bold;letter-spacing:1px;">' + tempPass + '</p>',
    '<p>Ao entrar com essa senha, você será direcionado para trocá-la antes de acessar o painel.</p>',
    '<p>Se você não solicitou este e-mail, ignore esta mensagem.</p>',
  ].join('')
  const text =
    'Olá,\n\n' +
    'Recebemos um pedido de recuperação de acesso ao painel do ' +
    companyName +
    '.\n\n' +
    'Sua senha provisória é: ' +
    tempPass +
    '\n\n' +
    'Ao entrar com essa senha, você será direcionado para trocá-la antes de acessar o painel.\n\n' +
    'Se você não solicitou este e-mail, ignore esta mensagem.'

  const message = new MailerMessage({
    fromName: companyName,
    fromAddress: $app.settings().meta.senderAddress,
    to: [{ address: user.email() }],
    subject: 'Recuperação de acesso — senha provisória do ' + companyName,
    html: html,
    text: text,
  })

  try {
    $app.newMailClient().send(message)
  } catch (mailErr) {
    console.log(
      '[ForgotPassword] Falha ao enviar e-mail para ' +
        user.email() +
        ': ' +
        (mailErr ? mailErr.message : String(mailErr)),
    )
    return e.json(200, {
      message: 'Se o e-mail estiver cadastrado, você receberá a senha provisória.',
    })
  }

  console.log('[ForgotPassword] E-mail com senha provisória enviado para ' + user.email())
  return e.json(200, {
    message: 'Se o e-mail estiver cadastrado, você receberá a senha provisória.',
  })
})
