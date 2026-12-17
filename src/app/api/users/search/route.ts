import { NextRequest, NextResponse } from "next/server";
import { requireSignedIn } from "@/lib/auth/require-signed-in";
import { cookies } from "next/headers";
import { debugLog } from "@/lib/utils/api-helpers";
import { DATAVERSE_COOKIES } from "@/lib/providers/dataverse/middleware";
import { queryDataverseAll } from "@/lib/providers/dataverse/client";
import { USER_PROFILE_ENTITY_SET, USER_PROFILE_FIELDS } from "@/lib/types/user-profile";

interface GraphUser {
  id: string;
  displayName: string;
  mail: string | null;
  userPrincipalName: string;
  givenName: string | null;
  surname: string | null;
  jobTitle: string | null;
  department: string | null;
}

interface GraphResponse {
  value: GraphUser[];
  "@odata.nextLink"?: string;
}

/** How many directory hits are read when the answer is narrowed to registered people afterwards. */
const REGISTERED_SCAN = 50;
/** Pages of directory hits followed, at most, while looking for registered people. */
const REGISTERED_MAX_PAGES = 6;

/**
 * The addresses of the people registered in this app (an active profile), lowercased.
 * Read with the caller's own Dataverse token, so it is the caller's privilege that decides.
 */
async function registeredAddresses(): Promise<Set<string> | null> {
  const token = (await cookies()).get(DATAVERSE_COOKIES.ACCESS_TOKEN)?.value;
  if (!token) return null;
  const records = await queryDataverseAll<Record<string, unknown>>(token, USER_PROFILE_ENTITY_SET, {
    select: [USER_PROFILE_FIELDS.email, USER_PROFILE_FIELDS.isActive],
  });
  return new Set(
    records
      .filter((r) => r[USER_PROFILE_FIELDS.isActive] !== false)
      .map((r) => String(r[USER_PROFILE_FIELDS.email] ?? "").trim().toLowerCase())
      .filter(Boolean)
  );
}

/**
 * Search users via Microsoft Graph API
 *
 * `registered=1` keeps only people who have an active profile in this app (the Mail
 * Notifications picker: a recipient must be somebody the app knows). User Management
 * searches the whole directory, because it is how a person gets registered.
 *
 * The Graph token arrives in the `Authorization` header rather than from a
 * cookie: this searches the *directory*, on the caller's own delegated
 * permission, and the app has no token of its own that could do it.
 *
 * ### Why it also checks this app's session
 *
 * It did not, and Graph validating the bearer felt like enough - it does stop
 * anyone reading a directory they have no right to. What it does not stop is
 * **anybody at all using this deployment as the thing that makes the call**:
 * present your own Graph token, and the request goes out from the app's
 * address, on the app's IP, with the app's rate limit. That is somebody else's
 * traffic wearing our name.
 *
 * So: Graph decides what the caller may read, and `requireSignedIn()` decides
 * whether this app will be the one to ask (rule 1 - the identity comes from
 * Dataverse, not from the header we were handed).
 */
export async function GET(request: NextRequest) {
  try {
    const signedIn = await requireSignedIn();
    if (!signedIn) {
      return NextResponse.json(
        { error: "Session expired - sign in again", code: "SESSION_EXPIRED" },
        { status: 401 }
      );
    }

    // Get Graph token from Authorization header
    const authHeader = request.headers.get("Authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return NextResponse.json(
        { error: "Missing Authorization header" },
        { status: 401 }
      );
    }

    const accessToken = authHeader.substring(7); // Remove "Bearer " prefix

    const { searchParams } = new URL(request.url);
    const query = searchParams.get("q")?.trim() || "";
    const limitParam = searchParams.get("limit");
    const limit = Math.min(Math.max(parseInt(limitParam || "15", 10) || 15, 1), 50);
    // Require at least 2 characters for search
    if (query.length < 2) {
      return NextResponse.json({ users: [] });
    }

    const registeredOnly = searchParams.get("registered") === "1";
    /* Graph is asked for more than `limit` when the answer is narrowed afterwards, or a
       common prefix would be filled by people who are not registered. */
    const graphTop = registeredOnly ? REGISTERED_SCAN : limit;
    let registered: Set<string> | null = null;
    if (registeredOnly) {
      registered = await registeredAddresses();
      // Could not establish who is registered: show nobody rather than the whole directory.
      if (!registered) return NextResponse.json({ users: [] });
    }
    const narrow = <T extends { email: string | null; userPrincipalName?: string }>(list: T[]): T[] =>
      (registered
        ? list.filter(
            (u) =>
              registered!.has((u.email ?? "").toLowerCase()) ||
              registered!.has((u.userPrincipalName ?? "").toLowerCase())
          )
        : list
      ).slice(0, limit);

    // Escape single quotes for OData
    const escapedQuery = query.replace(/'/g, "''");

    // Build OData filter - search by displayName, mail, or userPrincipalName
    // Using startswith for prefix matching and contains for substring matching
    const filter = `startswith(displayName,'${escapedQuery}') or startswith(givenName,'${escapedQuery}') or startswith(surname,'${escapedQuery}') or startswith(mail,'${escapedQuery}') or startswith(userPrincipalName,'${escapedQuery}')`;

    // Query Microsoft Graph API
    const graphUrl = new URL("https://graph.microsoft.com/v1.0/users");
    graphUrl.searchParams.set("$filter", filter);
    graphUrl.searchParams.set("$select", "id,displayName,mail,userPrincipalName,givenName,surname,jobTitle,department");
    graphUrl.searchParams.set("$top", graphTop.toString());
    graphUrl.searchParams.set("$orderby", "displayName");

    // The length, not the text: a people picker is typed into with colleagues'
    // names, and a production log is a poor place to accumulate who looks up whom.
    debugLog("UserSearch", "Searching the directory,", query.length, "characters");

    const graphResponse = await fetch(graphUrl.toString(), {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
    });

    if (!graphResponse.ok) {
      const errorText = await graphResponse.text();
      console.error("[UserSearch] Graph API error:", graphResponse.status, errorText);

      // If filter fails, try $search fallback (requires ConsistencyLevel header)
      if (graphResponse.status === 400) {
        debugLog("UserSearch", "Trying $search fallback...");

        const searchUrl = new URL("https://graph.microsoft.com/v1.0/users");
        /* `$search` terms are **double**-quoted, so the character to escape here
           is `"` - `escapedQuery` doubles `'` for the `$filter` above and leaves
           a quote to close the term early. It grants nothing (this runs on the
           caller's own Graph token) but it turns a name with a quote in it into
           a confusing 400. */
        const searchTerm = escapedQuery.replace(/"/g, "");
        searchUrl.searchParams.set("$search", `"displayName:${searchTerm}" OR "mail:${searchTerm}"`);
        searchUrl.searchParams.set("$select", "id,displayName,mail,userPrincipalName,givenName,surname,jobTitle,department");
        searchUrl.searchParams.set("$top", graphTop.toString());

        const searchResponse = await fetch(searchUrl.toString(), {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
            ConsistencyLevel: "eventual",
          },
        });

        if (searchResponse.ok) {
          const searchData: GraphResponse = await searchResponse.json();
          debugLog("UserSearch", "$search found", searchData.value.length, "users");

          const users = narrow(searchData.value.map((u) => ({
            id: u.id,
            userPrincipalName: u.userPrincipalName,
            email: u.mail || u.userPrincipalName,
            displayName: u.displayName,
            givenName: u.givenName,
            surname: u.surname,
            jobTitle: u.jobTitle,
            department: u.department,
          })));
          return NextResponse.json({ users });
        }
      }

      // Graph's own status, not a blanket 500: a 401 means the Graph token
      // expired and the browser can retry silently, a 403 means the directory
      // is closed to this account and retrying will never help. Answering 500
      // to both told the picker "the server is broken" in each case.
      return NextResponse.json(
        { error: "Failed to search users", status: graphResponse.status },
        { status: graphResponse.status >= 400 && graphResponse.status < 500 ? graphResponse.status : 502 }
      );
    }

    const data: GraphResponse = await graphResponse.json();
    debugLog("UserSearch", "Found", data.value.length, "users");

    /* A registered person may sit past the first page of hits (a common prefix), so while
       narrowing the next pages are followed until `limit` people are found. Only a link on
       Graph's own host is followed: the bearer token goes with it. */
    const narrowCount = (list: GraphUser[]) =>
      list.filter((u) => registered!.has((u.mail ?? "").toLowerCase()) || registered!.has(u.userPrincipalName.toLowerCase())).length;
    let hits = data.value;
    let next = data["@odata.nextLink"];
    for (let page = 1; registered && page < REGISTERED_MAX_PAGES && next; page++) {
      if (narrowCount(hits) >= limit || !next.startsWith("https://graph.microsoft.com/")) break;
      const more = await fetch(next, { headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" } });
      if (!more.ok) break;
      const moreData: GraphResponse = await more.json();
      hits = hits.concat(moreData.value);
      next = moreData["@odata.nextLink"];
    }

    // Transform response
    const users = narrow(hits.map((u) => ({
      id: u.id,
      userPrincipalName: u.userPrincipalName,
      email: u.mail || u.userPrincipalName,
      displayName: u.displayName,
      givenName: u.givenName,
      surname: u.surname,
      jobTitle: u.jobTitle,
      department: u.department,
    })));

    return NextResponse.json({ users });
  } catch (error) {
    console.error("[UserSearch] Error:", error);
    /* One sentence, whatever went wrong. This used to answer with the thrown
       message, which on a Graph failure is a service error naming the tenant
       and the query. */
    return NextResponse.json({ error: "Could not search the directory" }, { status: 500 });
  }
}
