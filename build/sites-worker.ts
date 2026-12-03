import handler from "vinext/server/fetch-handler";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding, ConnectorContext, ConnectorResult } from "../lib/connector-contract.mjs";

type PreviewContext = Exclude<ConnectorContext, { status: "success" }>
  | (Extract<ConnectorContext, { status: "success" }> & { sessionId: string });

type PreviewBinding = {
  getContext(): Promise<PreviewContext>;
  invoke(sessionId: string, ...args: Parameters<ConnectorBinding["invoke"]>): Promise<ConnectorResult>;
};

export default {
  fetch(request: Request, env: Cloudflare.Env & { CONNECTORS?: PreviewBinding }, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>) {
    let binding = ctx.props?.CONNECTORS;
    // Local preview emulates the same request-scoped capability. This branch and
    // the auxiliary service binding are absent from production builds.
    if (import.meta.env.DEV && !binding && env.CONNECTORS) {
      const preview = env.CONNECTORS;
      const expiresAt = Date.now() + 60_000;
      let context: Promise<PreviewContext> | undefined;
      const getPreviewContext = () => context ??= preview.getContext();
      const expired = {
        status: "request_context_expired",
        message: "This request has expired. Please try again.",
      } as const;
      binding = {
        async getContext() {
          if (Date.now() >= expiresAt) return expired;
          const result = await getPreviewContext();
          if (Date.now() >= expiresAt) return expired;
          if (result.status !== "success") return result;
          return { status: result.status, connectors: result.connectors };
        },
        async invoke(connectorId, actionName, args) {
          if (Date.now() >= expiresAt) return expired;
          const result = await getPreviewContext();
          if (Date.now() >= expiresAt) return expired;
          if (result.status !== "success") {
            return { status: result.status, message: "The preview session is unavailable." };
          }
          return preview.invoke(result.sessionId, connectorId, actionName, args);
        },
      };
    }
    return runWithConnectorBinding(binding, () => handler.fetch(request, env, ctx));
  },
};
