import { hostedApp } from "../server/hosted.js";
import { rewrittenAdminUrl } from "../server/admin-route.js";

let app;
export default function handler(req, res) {
  if (!app) {
    try {
      app = hostedApp(process.env);
    } catch {
      res.statusCode = 503;
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Cache-Control", "private, no-store");
      res.end(
        JSON.stringify({ error: "Administrator portal is not configured." }),
      );
      return;
    }
  }
  req.url = rewrittenAdminUrl(req.url);
  return app(req, res);
}
