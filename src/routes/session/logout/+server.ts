import { getSessionCookieOptions } from "$lib/env.server";
import { json, type RequestHandler } from "@sveltejs/kit";

export const POST = (async ({ cookies, url }) => {
  const cookieOptions = getSessionCookieOptions(url);

  cookies.delete("__session", {
    domain: cookieOptions.domain,
    path: cookieOptions.path,
  });
  cookies.set("__session", "", {
    ...cookieOptions,
    maxAge: 0,
    httpOnly: true,
    sameSite: "lax",
  });

  console.log("Cookie Deleted");

  return json({ deletion: "success" });
}) satisfies RequestHandler;
