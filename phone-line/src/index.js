// The phone line Worker.
//   /ivr/<IVR_SECRET>  the Yemot HaMashiach "api" extension (src/ivr/protocol.js)
//   /api/upload        the studio's list file, from the password-protected upload page
//   /api/logs          the line's event log, for the page /logs/ (same password; src/log.js)
//   /api/rosters       who is in every class of a month, for the same page (src/rosters.js)
//   everything else    static files in public/ (the upload page)
// Every answer to the phone line must be immediate; slow work (tzintuk) goes to ctx.waitUntil.
import { handleUpload } from './upload.js';
import { handleCall } from './ivr/call.js';
import { handleLogs, logEvent, errorDetail } from './log.js';
import { handleRosters } from './rosters.js';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/ivr/')) {
      // The secret in the path is the only proof the request comes from Yemot. Wrong: plain 404.
      const secret = url.pathname.slice('/ivr/'.length);
      if (!env.IVR_SECRET || secret !== env.IVR_SECRET) return new Response('Not found', { status: 404 });
      return ivr(request, env, ctx);
    }

    if (url.pathname === '/api/upload') {
      try {
        return await handleUpload(request, env, ctx);
      } catch (e) {
        console.error('upload error', e && e.stack);
        logEvent(env, ctx, { kind: 'error', detail: errorDetail(e, { where: 'upload' }) });
        return new Response(JSON.stringify({ ok: false, error: 'server' }), { status: 500, headers: { 'content-type': 'application/json' } });
      }
    }

    if (url.pathname === '/api/logs') {
      try {
        return await handleLogs(request, env);
      } catch (e) {
        console.error('logs error', e && e.stack);
        return new Response(JSON.stringify({ ok: false, error: 'server' }), { status: 500, headers: { 'content-type': 'application/json' } });
      }
    }

    if (url.pathname === '/api/rosters') {
      try {
        return await handleRosters(request, env);
      } catch (e) {
        console.error('rosters error', e && e.stack);
        return new Response(JSON.stringify({ ok: false, error: 'server' }), { status: 500, headers: { 'content-type': 'application/json' } });
      }
    }

    return env.ASSETS.fetch(request);
  },
};

// A student's call: src/ivr/call.js. Any error there still ends in a polite message.
function ivr(request, env, ctx) {
  return handleCall(request, env, ctx);
}

