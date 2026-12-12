import { diag, type Diagnostic } from "../diagnostics.js";
import { at, isStr, type RuleContext } from "./context.js";

/** RFC 9110 field-name: a token. */
const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

/**
 * Headers that carry credentials. SPEC.md names Authorization and Cookie as
 * examples; the rest are their standard companions and common API-key headers.
 */
const CREDENTIAL_HEADERS = new Set(["authorization", "proxy-authorization", "cookie", "set-cookie", "x-api-key", "x-auth-token"]);

/** §5.6: deliveryIdHeader. */
export function webhookRules(ctx: RuleContext): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const f of ctx.raw.webhooks.values()) {
    const h = f.data?.deliveryIdHeader;
    if (!isStr(h)) continue;
    if (!HEADER_NAME.test(h)) out.push(diag("OFS-5.6-delivery-id-header", `"${h}" is not a valid HTTP header name`, at(f, ["deliveryIdHeader"])));
    else if (CREDENTIAL_HEADERS.has(h.toLowerCase())) out.push(diag("OFS-5.6-delivery-id-credential", `deliveryIdHeader must not name the credential-bearing header "${h}"`, at(f, ["deliveryIdHeader"])));
  }
  return out;
}
