'use strict';
// Drop-in replacement for onCall(). A handler that throws something that is not an HttpsError (a Firestore/Storage/Admin SDK error,
// a TypeError, a missing index ...) used to reach the browser as the bare code "internal", which the portal shows as
// "The server could not finish this request". Now the real error is written to Cloud Logging together with the function name,
// and the person sees a short message with a reference id that can be searched in the logs. No stack, path or SDK text leaves the server.
const { onCall: rawOnCall, HttpsError } = require('firebase-functions/v2/https');
const crypto = require('crypto');

function onCall(opts, handler) {
    return rawOnCall(opts, async request => {
        try {
            return await handler(request);
        } catch (e) {
            if (e instanceof HttpsError) throw e;
            const ref = crypto.randomBytes(3).toString('hex');
            const name = (request.rawRequest && (request.rawRequest.path || request.rawRequest.url)) || 'function';
            console.error(`[${ref}] ${name} failed for ${request.auth ? request.auth.uid : 'anonymous'}:`, e && e.stack ? e.stack : e);
            throw new HttpsError('internal', `The server could not save this. Please try again; if it keeps happening, tell the administrator reference ${ref}.`, { ref });
        }
    });
}
module.exports = { onCall };
