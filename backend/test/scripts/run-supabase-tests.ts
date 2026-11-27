import { blockLegacyRemoteCertification } from '../helpers/cert-target.js';

try {
  blockLegacyRemoteCertification();
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
