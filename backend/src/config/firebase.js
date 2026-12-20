import admin from 'firebase-admin';
import { env } from './env.js';

let firebaseApp = null;
let firestoreDb = null;
let firebaseAuth = null;
let firebaseMessaging = null;
let firebaseEnabled = false;
let firebaseChecked = false;

export function initFirebaseAdmin() {
  if (firebaseChecked) {
    return { firebaseEnabled, firestoreDb, firebaseAuth, firebaseMessaging };
  }
  firebaseChecked = true;

  try {
    const hasServiceAccountJson = Boolean(env.firebase.serviceAccountJson);
    const hasIndividualFields = Boolean(
      env.firebase.projectId && env.firebase.clientEmail && env.firebase.privateKey
    );
    const hasAdc = Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS);

    // Only enable Firebase when real credentials exist; DATA_STORE_MODE=firebase alone is not enough.
    if (env.dataStoreMode === 'firebase' && !(hasServiceAccountJson || hasIndividualFields || hasAdc)) {
      console.warn('[CampusRide] DATA_STORE_MODE=firebase but no Firebase credentials found; using local store.');
    }
    if (hasServiceAccountJson || hasIndividualFields || hasAdc) {
      let credential;
      if (hasServiceAccountJson) {
        credential = admin.credential.cert(JSON.parse(env.firebase.serviceAccountJson));
      } else if (hasIndividualFields) {
        credential = admin.credential.cert({
          projectId: env.firebase.projectId,
          clientEmail: env.firebase.clientEmail,
          privateKey: env.firebase.privateKey,
        });
      } else {
        credential = admin.credential.applicationDefault();
      }

      firebaseApp = admin.apps.length
        ? admin.apps[0]
        : admin.initializeApp({
            credential,
            projectId: env.firebase.projectId || undefined,
          });

      firestoreDb = admin.firestore(firebaseApp);
      firebaseAuth = admin.auth(firebaseApp);
      firebaseMessaging = admin.messaging(firebaseApp);
      firebaseEnabled = true;
      console.log('[CampusRide] Firebase Admin SDK initialized.');
    } else {
      console.log('[CampusRide] Firebase credentials not provided; running in local persistent store mode.');
    }
  } catch (err) {
    console.warn('[CampusRide] Firebase Admin init skipped/failed; falling back to local store:', err.message);
    firebaseEnabled = false;
  }

  return { firebaseEnabled, firestoreDb, firebaseAuth, firebaseMessaging };
}

export function getFirebaseClients() {
  return initFirebaseAdmin();
}
