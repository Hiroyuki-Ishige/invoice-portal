/**
 * The gate of every route that makes or changes an invoice: the role table first (the screen), then
 * **only those who see every company** (Admin, F&A Admin). A User given Edit in Role Permissions still
 * sees only their own companies, so must not write documents addressed to others.
 */

import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { DATAVERSE_COOKIES } from "@/lib/providers/dataverse/middleware";
import { invoiceScopeOfCaller } from "./invoice-scope";
import { areaDeniedResponse, checkArea, deniedResponse } from "./require-signed-in";

export async function requireIssuer(): Promise<{ token: string } | { refused: NextResponse }> {
  const check = await checkArea("invoices", "edit");
  if (!check.user) return { refused: areaDeniedResponse(check) };
  const scope = await invoiceScopeOfCaller();
  if (!scope) return { refused: deniedResponse("not_permitted") };
  if (!scope.all) {
    return {
      refused: NextResponse.json({ error: "Only an Admin or F&A Admin may issue invoices.", code: "ROLE_PERMISSION" }, { status: 403 }),
    };
  }
  return { token: (await cookies()).get(DATAVERSE_COOKIES.ACCESS_TOKEN)!.value };
}
