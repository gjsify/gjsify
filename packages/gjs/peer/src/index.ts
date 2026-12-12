export { base32 } from './base32.js';
export {
    CERTIFICATE_VALIDITY_YEARS,
    buildSelfSignedCertificate,
    certificateFingerprint,
    normalizeFingerprint,
} from './certificate.js';
export type { SelfSignedCertificateOptions } from './certificate.js';
export {
    deviceIdOf,
    generateIdentity,
    loadIdentity,
    loadOrCreateIdentity,
    saveIdentity,
    signWithIdentity,
} from './identity.js';
export type { DeviceIdentity } from './identity.js';
