import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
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
              if (subscriptions.some((subscription) => ["active", "trialing", "past_due", "incomplete", "unpaid", "paused"].includes(subscription.status))) {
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
            changes.push(env.APP.prepare("DELETE FROM subscription WHERE referenceId = ?").bind(workspace.organization_id));
            changes.push(env.APP.prepare("DELETE FROM organization WHERE id = ?").bind(workspace.organization_id));
          }
          changes.push(env.APP.prepare("DELETE FROM pending_user_workspace_deletion WHERE user_id = ?").bind(user.id));
          await env.APP.batch(changes);
        },
      },
    },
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
