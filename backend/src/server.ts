import cors from 'cors'
import cookieParser from 'cookie-parser'
import express from 'express'
import { paystackWebhook, expireProPlans } from './controllers/payment.controller.js'
import { env } from './config/env.js'
import { adminRouter } from './routes/admin.routes.js'
import { authRouter } from './routes/auth.routes.js'
import { paperRouter } from './routes/paper.routes.js'
import { profileRouter } from './routes/profile.routes.js'
import { hierarchyRouter } from './routes/hierarchy.routes.js'
import { generationRouter } from './routes/generation.routes.js'
import { requireCsrf } from './middleware/csrf.js'
import { apiErrorHandler } from './middleware/errorHandler.js'
import { securityHeaders } from './middleware/securityHeaders.js'
import { prisma } from './lib/prisma.js'
import { compileOriginMatchers } from './utils/origin.js'
import { persistPermanentAdmin, RECAPP_ADMIN_EMAIL } from './services/auth.service.js'
import { paymentRouter } from './routes/payment.routes.js'
import { learnRouter } from './routes/learn.routes.js'

function logAiConfiguration() {
  if (env.ai.providers.gemini.apiKey) console.log('[config] Practice generation is ready.')
  else console.warn('[config] Practice generation may be unavailable. Check the server configuration.')
  if (env.mail.enabled) console.log('[config] Transactional email is ready.')
  else console.warn('[config] RESEND_API_KEY is not set: new accounts are auto-verified and reset emails cannot be delivered.')
}

const app = express()
app.disable('x-powered-by')

// Signature verification needs the exact raw bytes from Paystack.
app.post('/api/payments/webhook', express.raw({ type: 'application/json', limit: '256kb' }), paystackWebhook)

// Render terminates TLS at its proxy, so the app has to trust the
// X-Forwarded-* headers to see the real protocol and host: `secure` cookies,
// request logs and any future rate limiting all depend on it.
app.set('trust proxy', 1)
app.use(securityHeaders)

// FRONTEND_ORIGIN may list several origins (custom domain, www, previews) and an
// entry may carry a `*` host wildcard for hosts that mint a new subdomain per
// deploy (see utils/origin.ts). Localhost stays allowed so the Vite dev server
// keeps working.
const allowedFrontendOrigins = compileOriginMatchers([
  ...env.frontendOrigins,
  'http://localhost:5173',
  'http://127.0.0.1:5173',
])

// Same-origin and server-to-server calls send no Origin header at all; when a
// browser does send one it has to match the allow-list. Returning `false` leaves
// the response without Access-Control-Allow-Origin, which is what makes the
// browser block a disallowed origin — a rejected origin must never be reflected.
app.use(cors({
  origin: (origin, callback) => callback(null, !origin || allowedFrontendOrigins.some((matches) => matches(origin))),
  credentials: true,
}))
// Keep room for bounded legacy study-document requests; current document lessons
// store their extracted sections server-side and send only short chat turns.
app.use(express.json({ limit: '2mb' }))
app.use(cookieParser())
app.use(requireCsrf)

app.get('/health', (_request, response) => {
  response.json({ status: 'ok', service: 'recappedu-backend' })
})

app.use('/api/auth', authRouter)
app.use('/api/profile', profileRouter)
app.use('/api/payments', paymentRouter)
app.use('/api/hierarchy', hierarchyRouter)
app.use('/api', hierarchyRouter)
app.use('/api/admin', adminRouter)

app.use('/api/papers', paperRouter)
app.use('/api/generation', generationRouter)
app.use('/api/learn', learnRouter)

// The error middleware lives in middleware/errorHandler.ts so the upload
// contract can be regression-checked (scripts/upload-error-check.ts) without
// booting this server, its env and its database.
app.use(apiErrorHandler)


app.listen(env.port, () => {
  console.log(`RecappEdu API listening on http://localhost:${env.port}`)
  logAiConfiguration()
  void expireProPlans().catch(() => undefined)
  setInterval(() => { void expireProPlans().catch(() => undefined) }, 24 * 60 * 60 * 1000).unref()
  // Make sure the main admin account always has admin rights, even if a prior
  // edit or a partial migration dropped the flag.
  prisma.profile
    .findUnique({ where: { email: RECAPP_ADMIN_EMAIL }, select: { id: true } })
    .then((admin) => { if (admin) return persistPermanentAdmin(admin.id) })
    .catch(() => { /* non-fatal */ })
})
