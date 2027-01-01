import { markVerified } from './auth-latency.mjs';
import { sendKitEmail } from './email-templates.mjs';
const clients=new WeakMap();
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { organization } from "better-auth/plugins";
import { passkey } from "@better-auth/passkey";

export const APP_ORIGIN = "https://kit.volupai.com";
const LEGACY_ORIGIN = "https://kitvolupai.volup-gerencia.workers.dev";

// Keep sign-in credentials separate from the optional Calendar integration.
export function googleLoginConfigured(env) {
  return Boolean(env.GOOGLE_LOGIN_CLIENT_ID?.trim() && env.GOOGLE_LOGIN_CLIENT_SECRET?.trim());
}

export async function verifiedSession(auth, env, headers) {
  const session = await auth.api.getSession({ headers });
  if (env.ACCOUNT_EMAIL_ENABLED === "true" && !session?.user?.emailVerified) return null;
  if(session?.user?.id) markVerified(headers);
  return session;
}

async function sendAccountEmail(env, { to, subject, text }) {
  await sendKitEmail(env,{to,subject,text});
}

export function createAuth(env, request) {
  const configuredOrigin = new URL(env.APP_ORIGIN || APP_ORIGIN);
  if ((configuredOrigin.protocol !== "https:" && !(configuredOrigin.protocol === "http:" && configuredOrigin.hostname === "localhost")) || configuredOrigin.username || configuredOrigin.password || configuredOrigin.pathname !== "/" || configuredOrigin.search || configuredOrigin.hash) {
    throw new Error("APP_ORIGIN must be an HTTPS origin without a path.");
  }
  const allowedOrigins = [...new Set([configuredOrigin.origin, LEGACY_ORIGIN])];
  const requestOrigin = request ? new URL(request.url).origin : null;
  const appOrigin = allowedOrigins.includes(requestOrigin) ? requestOrigin : configuredOrigin.origin;
  const relyingPartyId = new URL(appOrigin).hostname;
  const accountEmailConfigured = Boolean(env.EMAIL && env.AUTH_EMAIL_FROM && env.ACCOUNT_EMAIL_ENABLED === "true");
  let pool=clients.get(env);
  if(!pool){pool=new Map();clients.set(env,pool);}
  const key=appOrigin+'|'+accountEmailConfigured;
  if(pool.has(key))return pool.get(key);
  const plugins = [
    organization({ allowUserToCreateOrganization: true, requireEmailVerificationOnInvitation: true }),
    passkey({
      rpID: relyingPartyId,
      rpName: "Kit Comercial Volup AI",
      origin: appOrigin,
    }),
  ];

  const client=betterAuth({
    appName: "Kit Comercial Volup AI",
    baseURL: appOrigin,
    basePath: "/api/auth",
    trustedOrigins: allowedOrigins,
    database: env.APP,
    secret: env.AUTH_SECRET,
    socialProviders: googleLoginConfigured(env) ? {
      google: {
        clientId: env.GOOGLE_LOGIN_CLIENT_ID.trim(),
        clientSecret: env.GOOGLE_LOGIN_CLIENT_SECRET.trim(),
        prompt: "select_account",
        includeGrantedScopes: false,
      },
    } : {},
    account: { accountLinking: { requireLocalEmailVerified: true } },
    user: {
      deleteUser: {
        enabled: true,
        beforeDelete: async (user) => {
          await env.APP.prepare("DELETE FROM pending_user_workspace_deletion WHERE user_id = ?").bind(user.id).run();
          const { results: memberships = [] } = await env.APP.prepare(
            "SELECT o.id, m.role FROM organization o JOIN member m ON m.organizationId = o.id WHERE m.userId = ?",
          ).bind(user.id).all();
          const decisions = [];
          for (const org of memberships) {
            const successor = await env.APP.prepare(
              "SELECT userId, role FROM member WHERE organizationId = ? AND userId != ? ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, createdAt ASC LIMIT 1",
            ).bind(org.id, user.id).first();
            if (!successor) {
              const { results: subscriptions = [] } = await env.APP.prepare(
                "SELECT status FROM subscription WHERE referenceId = ?",
              ).bind(org.id).all();
              const { results: abacateSubscriptions = [] } = await env.APP.prepare(
                "SELECT status FROM billing_subscription WHERE organization_id = ?",
              ).bind(org.id).all();
              if (subscriptions.some((subscription) => ["active", "trialing", "past_due", "incomplete", "unpaid", "paused"].includes(subscription.status)) || abacateSubscriptions.some((subscription) => ["creating", "pending", "active", "past_due"].includes(subscription.status))) {
                throw APIError.from("CONFLICT", { message: "Cancele a assinatura deste espaço antes de excluir a conta." });
              }
              decisions.push({ organizationId: org.id, solo: true });
            } else {
              const otherOwner = await env.APP.prepare(
                "SELECT userId FROM member WHERE organizationId = ? AND userId != ? AND role = 'owner' LIMIT 1",
              ).bind(org.id, user.id).first();
              decisions.push({ organizationId: org.id, solo: false, transferOwner: org.role === "owner" && !otherOwner, successorId: successor.userId });
            }
          }

          const inFlight=await env.APP.prepare(`SELECT r.id FROM partner_payout r JOIN partner p ON p.id=r.partner_id
            WHERE p.user_id=? AND r.status IN ('reserved','submitted','unknown') LIMIT 1`).bind(user.id).first();
          if(inFlight)throw APIError.from("CONFLICT",{message:"Conclua a conciliação dos repasses antes de excluir a conta."});
          for(const decision of decisions.filter(d=>d.solo)){
            if(await env.APP.prepare('SELECT 1 FROM partner_attribution WHERE organization_id=?').bind(decision.organizationId).first())
              throw APIError.from("CONFLICT",{message:"Este espaço possui vínculo financeiro. Solicite ao suporte a exclusão com retenção dos registros legais."});
          }
          await env.APP.batch([
            env.APP.prepare(`UPDATE partner SET user_id=NULL,email=NULL,referral_code=NULL,automatic_payout_consent_at=NULL,
              beneficiary_verified_at=NULL,beneficiary_verified_by=NULL,beneficiary_evidence=NULL,terms_version=NULL,terms_accepted_at=NULL WHERE user_id=?`).bind(user.id),
            env.APP.prepare('DELETE FROM partner_application WHERE user_id=?').bind(user.id)
          ]);
          const changes = [];
          for (const decision of decisions) {
            if (decision.solo) {
              changes.push(env.APP.prepare("INSERT INTO pending_user_workspace_deletion (user_id, organization_id) VALUES (?, ?)").bind(user.id, decision.organizationId));
            }
          }
          for (const decision of decisions) {
            if (!decision.solo && decision.transferOwner) {
              changes.push(env.APP.prepare("UPDATE member SET role = 'owner' WHERE organizationId = ? AND userId = ?").bind(decision.organizationId, decision.successorId));
            }
          }
          for (let index = 0; index < changes.length; index += 100) await env.APP.batch(changes.slice(index, index + 100));
        },
        afterDelete: async (user) => {
          const { results: pending = [] } = await env.APP.prepare(
            "SELECT organization_id FROM pending_user_workspace_deletion WHERE user_id = ?",
          ).bind(user.id).all();
          const changes = [];
          for (const workspace of pending) {
            changes.push(env.APP.prepare("DELETE FROM organization WHERE id = ?").bind(workspace.organization_id));
          }
          changes.push(env.APP.prepare("DELETE FROM pending_user_workspace_deletion WHERE user_id = ?").bind(user.id));
          await env.APP.batch(changes);
        },
      },
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: accountEmailConfigured,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      autoSignIn: true,
      revokeSessionsOnPasswordReset: true,
      ...(accountEmailConfigured ? { sendResetPassword: async ({ user, url }) => sendAccountEmail(env, { to: user.email, subject: "Recuperar acesso ao Kit Comercial", text: `Olá, ${user.name || ""}.\n\nUse este link para definir uma nova senha. Ele expira conforme as regras de segurança da sua conta:\n${url}\n\nSe você não solicitou a recuperação, ignore esta mensagem.` }) } : {}),
    },
    emailVerification: accountEmailConfigured ? {
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) => sendAccountEmail(env, { to: user.email, subject: "Confirme seu e-mail do Kit Comercial", text: `Olá, ${user.name || ""}.\n\nConfirme seu endereço de e-mail para concluir o cadastro:\n${url}\n\nSe você não criou esta conta, ignore esta mensagem.` }),
    } : { sendOnSignUp: false },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 100,
      customStorage: {
        async consume(key, rule) {
          const now = Date.now(), windowMs = rule.window * 1000;
          const row = await env.APP.prepare(
            "INSERT INTO auth_rate_limit (key, count, lastRequest) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = CASE WHEN excluded.lastRequest - auth_rate_limit.lastRequest >= ? THEN 1 ELSE auth_rate_limit.count + 1 END, lastRequest = CASE WHEN excluded.lastRequest - auth_rate_limit.lastRequest >= ? THEN excluded.lastRequest ELSE auth_rate_limit.lastRequest END RETURNING count, lastRequest",
          ).bind(key, now, windowMs, windowMs).first();
          if (Math.random() < 0.01) await env.APP.prepare("DELETE FROM auth_rate_limit WHERE lastRequest < ?").bind(now - 86400000).run();
          const allowed = Number(row?.count || 0) <= rule.max;
          return { allowed, retryAfter: allowed ? null : Math.max(1, Math.ceil((windowMs - (now - Number(row.lastRequest))) / 1000)) };
        },
      },
    },
    advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
    plugins,
  });
  pool.set(key,client);
  return client;
}
