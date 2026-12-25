export function rewrittenAdminUrl(value) {
  if (value.split("?")[0] !== "/api/admin") return value;
  const url = new URL(value, "https://localhost");
  const routes = url.searchParams.getAll("route");
  if (routes.length !== 1 || !(/^[A-Za-z0-9]+$/.test(routes[0]) || ["auth/google/start","auth/google/callback"].includes(routes[0]))) return value;
  url.searchParams.delete("route");
  return "/api/" + routes[0] + url.search;
}
