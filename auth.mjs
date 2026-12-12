import { betterAuth } from "better-auth";
import { organization } from "better-auth/plugins";
import { passkey } from "@better-auth/passkey";
import { stripe } from "@better-auth/stripe";
import Stripe from "stripe";

export const APP_ORIGIN = "https://kitvolupai.volup-gerencia.workers.dev";

export function createAuth(env) {
  const configuredOrigin = new URL(env.APP_ORIGIN || APP_ORIGIN);
  if ((configuredOrigin.protocol !== "https:" && !(configuredOrigin.protocol === "http:" && configuredOrigin.hostname === "localhost")) || configuredOrigin.username || configuredOrigin.password || configuredOrigin.pathname !== "/" || configuredOrigin.search || configuredOrigin.hash) {
    throw new Error("APP_ORIGIN must be an HTTPS origin without a path.");
  }
  const appOrigin = configuredOrigin.origin;
  const relyingPartyId = configuredOrigin.hostname;
  const plugins = [
    organization({ allowUserToCreateOrganization: true, requireEmailVerificationOnInvitation: true }),
    passkey({
      rpID: relyingPartyId,
      rpName: "Kit Comercial Volup AI",
      origin: appOrigin,
    }),
  ];

  const billingEnabled = Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET && env.STRIPE_PRO_MONTHLY_PRICE_ID);
  if (billingEnabled) {
    const stripeClient = new Stripe(env.STRIPE_SECRET_KEY, { apiVersion: "2026-09-30.endive" });
    plugins.push(stripe({
      stripeClient,
      stripeWebhookSecret: env.STRIPE_WEBHOOK_SECRET,
      subscription: {
        enabled: true,
        requireEmailVerification: false,
        plans: [{ name: "pro", priceId: env.STRIPE_PRO_MONTHLY_PRICE_ID, limits: { seats: 5, monthlyAiCredits: 100 } }],
        authorizeReference: async ({ user, referenceId, action }) => {
          const membership = await env.APP.prepare(
            "SELECT role FROM member WHERE organizationId = ? AND userId = ? LIMIT 1",
          ).bind(referenceId, user.id).first();
          if (!membership) return false;
          if (["upgrade-subscription", "cancel-subscription", "restore-subscription"].includes(action)) {
            return membership.role === "owner" || membership.role === "admin";
          }
          return true;
        },
      },
      organization: { enabled: true },
    }));
  }

  return betterAuth({
    appName: "Kit Comercial Volup AI",
    baseURL: appOrigin,
    basePath: "/api/auth",
    trustedOrigins: [appOrigin],
    database: env.APP,
    secret: env.AUTH_SECRET,
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      autoSignIn: true,
    },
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
}
