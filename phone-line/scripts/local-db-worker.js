// The Worker behind local-db.js: runs statements on a local D1 and returns the results.
// Only for the tests and the call simulator; it is never deployed.
export default {
  async fetch(req, env) {
    const { list, batch } = await req.json();
    const all = list.map((s) => env.DB.prepare(s.sql).bind(...s.params));
    try {
      return Response.json({ results: batch ? await env.DB.batch(all) : [await all[0].run()] });
    } catch (e) {
      return Response.json({ error: String(e.message || e) });
    }
  },
};
