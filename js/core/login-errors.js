// Turns any sign-in failure (Firebase Auth SDK error, Cloud Function error, network failure) into ONE short, friendly sentence.
// This file has no imports so it can be tested in plain Node. Nothing from the original error (code, message, stack) is ever shown to the person.
export const LOGIN_MESSAGES = {
    credentials: 'Incorrect Login ID or Password. Please check your credentials and try again.',
    not_found: 'No account found. Please check your Login ID and try again.',
    network: 'Unable to log in right now. Please check your internet connection and try again.',
    inactive: 'This account is inactive. Please contact the administrator.',
    wrong_portal: 'This account is not registered for this login portal. Please choose the correct portal and try again.',
    too_many: 'Too many attempts. Please wait a few minutes and try again.'
};

/** Error type thrown by login(). `kind` is one of the keys above (or "validation" for a typing mistake caught before sign-in). */
export class LoginError extends Error {
    constructor(kind, message) {
        super(message || LOGIN_MESSAGES[kind] || LOGIN_MESSAGES.network);
        this.name = 'LoginError';
        this.kind = kind;
    }
}

// Firebase Auth SDK codes
const AUTH_CREDENTIALS = ['auth/invalid-credential', 'auth/wrong-password', 'auth/invalid-email', 'auth/missing-password', 'auth/invalid-login-credentials'];
const AUTH_NOT_FOUND = ['auth/user-not-found'];
const AUTH_INACTIVE = ['auth/user-disabled'];
const AUTH_TOO_MANY = ['auth/too-many-requests'];

/**
 * Classify a failure.
 *  - Wrong password / unknown credentials  -> credentials (or not_found where Firebase says so)
 *  - Paused account (Auth user disabled, or the server says it is paused) -> inactive
 *  - Anything the person cannot fix (offline, server error, signing problem, timeout, unknown code) -> network
 * An unknown error is NEVER treated as a wrong password.
 */
export function classifyLoginError(e) {
    const code = String((e && e.code) || '');
    const reason = e && e.details && typeof e.details === 'object' ? String(e.details.reason || '') : '';
    if (AUTH_INACTIVE.includes(code) || reason === 'inactive') return 'inactive';
    if (reason === 'wrong_portal') return 'wrong_portal';
    if (reason === 'no_profile' || AUTH_NOT_FOUND.includes(code)) return 'not_found';
    if (AUTH_TOO_MANY.includes(code)) return 'too_many';
    if (AUTH_CREDENTIALS.includes(code)) return 'credentials';
    return 'network';
}

/** Always returns a LoginError carrying the friendly text. Already-friendly LoginErrors pass through unchanged. */
export function toLoginError(e) {
    if (e instanceof LoginError) return e;
    return new LoginError(classifyLoginError(e));
}
