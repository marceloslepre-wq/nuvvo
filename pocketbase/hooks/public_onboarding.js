// Hook de cadastro público /cadastro
// Permite que uma nova empresa/locadora faça seu primeiro cadastro e entre em trial por padrão
// Provisiona completamente a nova instância com site_settings vazia e evento em license_renewals
routerAdd('POST', '/backend/v1/public/onboarding', (e) => {
  const body = e.requestInfo().body || {}
  const name = (body.name || '').trim()
  const email = (body.email || '').trim().toLowerCase()
  const password = body.password || ''
  const phone = (body.phone || '').trim()
  const planId = body.plan_id || ''
  const cnpj = (body.cnpj || '').trim()
  const cleanDoc = cnpj.replace(/\D/g, '')
  const slug = (body.slug || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')

  if (!name) return e.badRequestError('Nome da empresa/cliente é obrigatório')
  if (!email) return e.badRequestError('E-mail é obrigatório')
  if (!password || password.length < 8) {
    return e.badRequestError('Senha deve conter no mínimo 8 caracteres')
  }
  if (!slug) return e.badRequestError('Subdomínio/Identificador é obrigatório')

  // Validação opcional de documento (CPF ou CNPJ) se fornecido
  if (cleanDoc) {
    const isValidCpf = (val) => {
      if (val.length !== 11) return false
      if (/^(\d)\1{10}$/.test(val)) return false
      let sum = 0
      for (let i = 0; i < 9; i++) sum += parseInt(val.charAt(i), 10) * (10 - i)
      let rev = 11 - (sum % 11)
      if (rev === 10 || rev === 11) rev = 0
      if (rev !== parseInt(val.charAt(9), 10)) return false
      sum = 0
      for (let i = 0; i < 10; i++) sum += parseInt(val.charAt(i), 10) * (11 - i)
      rev = 11 - (sum % 11)
      if (rev === 10 || rev === 11) rev = 0
      if (rev !== parseInt(val.charAt(10), 10)) return false
      return true
    }

    const isValidCnpj = (val) => {
      if (val.length !== 14) return false
      if (/^(\d)\1{13}$/.test(val)) return false
      const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
      let sum = 0
      for (let i = 0; i < 12; i++) sum += parseInt(val.charAt(i), 10) * w1[i]
      let rem = sum % 11
      const d1 = rem < 2 ? 0 : 11 - rem
      if (parseInt(val.charAt(12), 10) !== d1) return false
      const w2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
      sum = 0
      for (let i = 0; i < 13; i++) sum += parseInt(val.charAt(i), 10) * w2[i]
      rem = sum % 11
      const d2 = rem < 2 ? 0 : 11 - rem
      if (parseInt(val.charAt(13), 10) !== d2) return false
      return true
    }

    if (cleanDoc.length === 11) {
      if (!isValidCpf(cleanDoc)) {
        return e.badRequestError('CPF inválido')
      }
    } else if (cleanDoc.length === 14) {
      if (!isValidCnpj(cleanDoc)) {
        return e.badRequestError('CNPJ inválido')
      }
    } else {
      return e.badRequestError('Documento inválido. Informe CPF (11 dígitos) ou CNPJ (14 dígitos)')
    }
  }

  // Checar se slug de tenant já existe
  try {
    $app.findFirstRecordByData('tenants', 'slug', slug)
    return e.badRequestError('Este endereço/subdomínio já está em uso')
  } catch (_) {}

  // Checar se e-mail de usuário já existe
  try {
    $app.findAuthRecordByEmail('users', email)
    return e.badRequestError('Este e-mail já está cadastrado')
  } catch (_) {}

  // TRAVA de CNPJ/CPF duplicado — compara apenas os DÍGITOS do documento,
  // cobrindo máscara/espaços e também CNPJ vs CPF quando a numeração coincide.
  // A validação final é sempre no backend, na criação da conta.
  if (cleanDoc) {
    try {
      const rows = $app
        .db()
        .newQuery(
          "SELECT id, name FROM tenants WHERE REPLACE(REPLACE(REPLACE(REPLACE(document_cnpj, '.', ''), '-', ''), '/', ''), ' ', '') = {:doc} LIMIT 1",
        )
        .bind({ doc: cleanDoc })
        .all()
      if (rows && rows.length > 0) {
        return e.badRequestError(
          'Este CNPJ/CPF já está cadastrado no programa. Se já possui conta, faça login.',
        )
      }
    } catch (dupErr) {
      // Fallback: consulta via API de records caso a consulta SQL falhe
      try {
        const all = $app.findRecordsByFilter('tenants', 'document_cnpj != ""', '-created', 500, 0)
        for (const t of all) {
          const digits = (t.getString('document_cnpj') || '').replace(/\D/g, '')
          if (digits && digits === cleanDoc) {
            return e.badRequestError(
              'Este CNPJ/CPF já está cadastrado no programa. Se já possui conta, faça login.',
            )
          }
        }
      } catch (_) {}
      console.log(
        '[Onboarding] Verificação de documento duplicado falhou: ' +
          (dupErr ? dupErr.message : String(dupErr)),
      )
    }
  }

  // Buscar plano selecionado ou padrão
  let selectedPlan = null
  if (planId) {
    try {
      selectedPlan = $app.findRecordById('plans', planId)
    } catch (_) {}
  }

  if (!selectedPlan) {
    try {
      selectedPlan = $app.findFirstRecordByData('plans', 'slug', 'plano-basico')
    } catch (_) {
      try {
        const allPlans = $app.findRecordsByFilter('plans', "status = 'active'", 'order', 1, 0)
        if (allPlans.length > 0) selectedPlan = allPlans[0]
      } catch (_) {}
    }
  }

  const trialDays = 15
  const now = new Date()
  const expiration = new Date(now.getTime() + trialDays * 24 * 60 * 60 * 1000)

  const tenantsCol = $app.findCollectionByNameOrId('tenants')
  const tenantRecord = new Record(tenantsCol)
  tenantRecord.set('name', name)
  tenantRecord.set('slug', slug)
  tenantRecord.set('subdomain', slug)
  tenantRecord.set('phone', phone)
  tenantRecord.set('email', email)
  tenantRecord.set('status', 'active')
  tenantRecord.set('plan_status', 'trial')
  tenantRecord.set('trial_days', trialDays)
  tenantRecord.set('document_cnpj', cnpj)
  tenantRecord.set('start_date', now.toISOString())
  tenantRecord.set('expiration_date', expiration.toISOString())
  tenantRecord.set('whatsapp_status', 'disconnected')
  tenantRecord.set('is_origin', false)

  if (selectedPlan) {
    tenantRecord.set('plan', selectedPlan.id)
    tenantRecord.set('effective_value', selectedPlan.getInt('price') || 0)
    tenantRecord.set('effective_unit_limit', 0)
    tenantRecord.set('effective_user_limit', selectedPlan.getInt('user_limit') || 2)
    tenantRecord.set(
      'effective_product_limit',
      selectedPlan.getInt('product_limit') || selectedPlan.getInt('user_limit') || 2,
    )
  }

  try {
    $app.save(tenantRecord)
  } catch (err) {
    return e.badRequestError('Erro ao criar empresa: ' + err.message)
  }

  // 1. Criar site_settings própria do tenant (vazia/própria, sem herdar dados da origem)
  try {
    const siteSettingsCol = $app.findCollectionByNameOrId('site_settings')
    const ssRecord = new Record(siteSettingsCol)
    ssRecord.set('tenant', tenantRecord.id)
    ssRecord.set('phone', phone)
    ssRecord.set('email', email)
    ssRecord.set('about_us', '')
    ssRecord.set('terms', '')
    ssRecord.set('privacy', '')
    ssRecord.set('returns', '')
    $app.save(ssRecord)
  } catch (err) {
    console.log('Erro ao criar site_settings:', err)
  }

  // 2. Criar registro inicial em license_renewals (evento license_created)
  // Para que a licença apareça imediatamente e tenha histórico no Painel Master e admin
  try {
    const renewalsCol = $app.findCollectionByNameOrId('license_renewals')
    const renRecord = new Record(renewalsCol)
    renRecord.set('tenant', tenantRecord.id)
    renRecord.set('new_expiration', expiration.toISOString())
    renRecord.set('days_added', trialDays)
    renRecord.set('amount_paid', 0)
    renRecord.set('notes', 'Conta criada via Onboarding público (Trial 15 dias)')
    renRecord.set('renewed_by', 'Auto Onboarding')
    renRecord.set('event_type', 'license_created')
    renRecord.set('plan_name', selectedPlan ? selectedPlan.getString('name') : 'Básico')
    renRecord.set('description', 'Criação de licença em período de testes (15 dias)')
    renRecord.set('period_display', '15 dias de teste grátis')
    $app.save(renRecord)
  } catch (err) {
    console.log('Erro ao criar license_renewals:', err)
  }

  // 3. Criar usuário gestor da nova empresa (NUNCA master)
  const usersCol = $app.findCollectionByNameOrId('users')
  const userRecord = new Record(usersCol)
  userRecord.setEmail(email)
  userRecord.setPassword(password)
  userRecord.setVerified(true)
  userRecord.set('name', name + ' (Administrador)')
  userRecord.set('role', 'gestor')
  userRecord.set('tenant', tenantRecord.id)

  try {
    $app.save(userRecord)
  } catch (err) {
    // rollback tenant se falhar
    try {
      $app.delete(tenantRecord)
    } catch (_) {}
    return e.badRequestError('Erro ao criar usuário: ' + err.message)
  }

  // 4. Disparo automático de pedido para a plataforma Sholver (fire-and-forget, unidirecional)
  // Conclusão do cadastro do cliente -> disparo com metodo_pagamento "GRATUITO" e status "trial_ativo"
  try {
    const rawApiUrl = ($os.getenv('SHOLVER_API_URL') || '').trim()
    const webhookSecret = ($os.getenv('NUVVO_WEBHOOK_SECRET') || '').trim()
    const orderNumber = 'NUVVO-' + tenantRecord.id

    if (!rawApiUrl) {
      console.log(
        '[Sholver Webhook] Ignorado no Onboarding: SHOLVER_API_URL não configurada. Pedido:',
        orderNumber,
      )
    } else if (!webhookSecret) {
      console.log(
        '[Sholver Webhook] Ignorado no Onboarding: NUVVO_WEBHOOK_SECRET não configurada. Pedido:',
        orderNumber,
      )
    } else {
      const cleanRawUrl = rawApiUrl.replace(/\/+$/, '')
      const targetUrl = cleanRawUrl.endsWith('/backend/v1/webhook/nuvvo')
        ? cleanRawUrl
        : cleanRawUrl + '/backend/v1/webhook/nuvvo'
      const planName = selectedPlan ? selectedPlan.getString('name') : 'Básico'

      const sholverPayload = {
        numero_pedido: orderNumber,
        cliente: {
          razao_social: name,
          nome_fantasia: '',
          email: email,
          telefone: phone,
          whatsapp: phone || '',
          documento: cnpj,
        },
        plano: {
          nome: planName,
        },
        produto: 'Nuvvo',
        valor: 0.0,
        metodo_pagamento: 'GRATUITO',
        status: 'trial_ativo',
      }

      console.log(
        '[Sholver Webhook] Enviando pedido de Onboarding para ' +
          targetUrl +
          ' | Pedido: ' +
          orderNumber +
          ' | Cliente: ' +
          name,
      )

      const sholverRes = $http.send({
        url: targetUrl,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': webhookSecret,
          'X-Sholver-Secret': webhookSecret,
        },
        body: JSON.stringify(sholverPayload),
        timeout: 10,
      })

      const isSuccess = sholverRes.statusCode >= 200 && sholverRes.statusCode < 300
      console.log(
        '[Sholver Webhook] Resposta Onboarding recebida. HTTP ' +
          sholverRes.statusCode +
          ' para pedido ' +
          orderNumber +
          ' (Sucesso: ' +
          isSuccess +
          ')',
      )
    }
  } catch (sholverErr) {
    // Fire-and-forget: NUNCA interrompe ou quebra o fluxo de onboarding
    console.log(
      '[Sholver Webhook Erro] Falha no disparo de Onboarding (tenant ' +
        tenantRecord.id +
        '): ' +
        (sholverErr ? sholverErr.message : String(sholverErr)),
    )
  }

  return e.json(200, {
    success: true,
    tenant: {
      id: tenantRecord.id,
      name: tenantRecord.getString('name'),
      slug: tenantRecord.getString('slug'),
      plan_status: tenantRecord.getString('plan_status'),
      expiration_date: tenantRecord.getString('expiration_date'),
    },
    user: {
      id: userRecord.id,
      email: userRecord.getString('email'),
      name: userRecord.getString('name'),
    },
  })
})
