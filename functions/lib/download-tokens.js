'use strict';

// Only private Storage areas. Public site images and unknown paths are never changed.
const prefixes = [
    'student-photos/', 'answer-sheets/', 'alumni-photos/',
    'bcc-content/notes/', 'bcc-content/homework/', 'bcc-content/fees/',
    'bcc-content/super15/', 'bcc-content/super15-uploads/',
    'bcc-enotes/private-images/', 'bcc-enotes/images/', 'bcc-enotes/source/'
];
const isPrivate = name => typeof name === 'string' && prefixes.some(p => name.startsWith(p));
const field = 'firebaseStorageDownloadTokens';

async function protect(file, apply = false) {
    if (!isPrivate(file.name)) return false;
    // Read current metadata even for a retried or out-of-order event.
    for (let attempt = 0; attempt < 3; attempt++) {
        try {
            const [m] = await file.getMetadata();
            if (!m.metadata?.[field]) return false;
            if (!apply) return true;
            if (!m.generation || !m.metageneration) throw new Error('Missing object version');
            await file.setMetadata({ metadata: { [field]: null } }, {
                ifGenerationMatch: m.generation, ifMetagenerationMatch: m.metageneration
            });
            return true;
        } catch (e) {
            if (e.code === 404) return false;
            if (e.code !== 412 || attempt === 2) throw new Error('Private object metadata operation failed');
        }
    }
}
module.exports = { prefixes, isPrivate, protect };
